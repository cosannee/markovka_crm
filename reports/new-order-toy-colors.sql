-- Только чтение. Одна строка на игрушку в заказе со статусом «Новый».
select
  o.data->>'num' as "Заказ",
  i.ordinality as "Игрушка №",
  i.value->>'toyType' as "Тип игрушки",
  i.value->>'count' as "Количество",
  i.value->>'toyColor' as "Цвет уже выбран",
  i.value->>'comment' as "Комментарий к игрушке",
  o.data->>'comment' as "Комментарий к заказу"
from public.orders o
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(o.data->'items')='array' and jsonb_array_length(o.data->'items')>0
      then o.data->'items'
    else jsonb_build_array(o.data)
  end
) with ordinality as i(value,ordinality)
where o.data->>'status'='new'
order by o.data->>'num', i.ordinality;
