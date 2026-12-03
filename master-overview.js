const timeZone='Asia/Vladivostok';
const dayMs=86400000;
const dayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone,day:'numeric',month:'short'});
const fullDate=new Intl.DateTimeFormat('ru-RU',{timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'});
const responseTime=new Intl.DateTimeFormat('ru-RU',{timeZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const messages=[
 'Великие дела начинаются с маленьких лапок.',
 'Сегодня отличный день, чтобы сотворить кого-нибудь миленького.',
 'Официально разрешаем обниматься с результатами своей работы.',
 'У каждого великого дела есть свои ушки.',
 'В любой непонятной ситуации — погладь мишку.',
 'Швейная машинка тоже любит комплименты.',
 'Где-то очень ждут того, кого ты сегодня создаёшь.',
 'Работаем над увеличением количества объятий в мире.',
 'Твоими руками создаются чьи-то семейные реликвии.',
 'Не забудь про себя среди всех этих мишек.',
 'Как здорово, что ты умеешь такое.',
 'Ты не просто шьёшь. Ты сохраняешь время.',
 'Расправь плечики. Улыбнись. Продолжай, когда захочется.',
 'Я бы помог, но у меня лапки.'
];

export function overviewWeeks(now=Date.now()){
 const offset=10*3600000;
 const today=new Date(now+offset);
 const daysSinceMonday=(today.getUTCDay()+6)%7;
 const start=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-daysSinceMonday)-offset;
 const next=start+7*dayMs;
 const deadline=next-2*dayMs;
 return {start,next,deadline,canSubmit:now<deadline,key:new Date(next+offset).toISOString().slice(0,10),day:Math.floor((now+offset)/dayMs)};
}
export function summarizeMasterWeek(list,master,start,next,craftStages,quantity,isReady){
 const stages=[{key:'pending',label:'Ожидает раскроя'},...craftStages,
  {key:'ready',label:'Готово'},{key:'check',label:'Уточнить готовность'},{key:'planned',label:'К отправке'},{key:'sent',label:'Отправлено или завершено'}];
 const counts=new Map(stages.map(stage=>[stage.key,0]));
 let total=0,made=0,nextAssigned=0;
 const inside=ts=>Number.isFinite(ts)&&ts>=start&&ts<next;
 for(const o of list){
  if(o.master!==master)continue;
  const qty=quantity(o);
  if(o.status==='nextweek'){nextAssigned+=qty;continue;}
  const status=o.status==='archived'?o.prevStatus:o.status;
  const finished=['sent','done'].includes(status);
  const ready=isReady(o)||finished;
  if(ready&&Number.isFinite(o.readyAt)&&o.readyAt<start)continue;
  if(!['work','ready','planned'].includes(o.status)&&!(finished&&(inside(o.readyAt)||inside(o.sentAt)||inside(o.closedAt))))continue;
  const stage=finished?'sent':o.status==='planned'?(ready?'planned':'check'):ready?'ready':craftStages.some(c=>c.key===o.craftStage)?o.craftStage:'pending';
  counts.set(stage,counts.get(stage)+qty);
  total+=qty;
  if(ready)made+=qty;
 }
 return {total,made,nextAssigned,stages:stages.map(stage=>({...stage,count:counts.get(stage.key)}))};
}
export function shipmentCounts(list,person,isReady,isPaid,hasWaybill){
 const counts={packing:0,shipping:0};
 for(const o of list){
  if(o.master!==person||!['ready','planned'].includes(o.status)||!isReady(o)||!isPaid(o))continue;
  if(hasWaybill(o))counts.shipping++;
  else counts.packing++;
 }
 return counts;
}
export function lastWarehouseEntry(stock,profileId,previewPerson){
 const owner=previewPerson?stock.people.find(person=>person.name===previewPerson)?.id:profileId;
 const warehouse=stock.warehouses.find(w=>w.owner_id===owner);
 if(!warehouse)return null;
 const latest=stock.balances.reduce((max,b)=>{
  const checked=Date.parse(b.checked_at);
  return b.warehouse_id===warehouse.id&&Number.isFinite(checked)?Math.max(max,checked):max;
 },-Infinity);
 return Number.isFinite(latest)?latest:null;
}
function weekLabel(start){
 return dayFormat.format(start)+' — '+dayFormat.format(start+7*dayMs-1);
}
function dailyMessage(name,day){
 const shift=[...name].reduce((n,c)=>n+c.codePointAt(0),0);
 return messages[((day+shift)%messages.length+messages.length)%messages.length];
}
async function overviewRpc(name,payload){
 const r=await sbFetch(SB_URL+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{...sbHeaders(),'Content-Type':'application/json'},
  body:JSON.stringify(payload)
 });
 const value=await r.json();
 if(!r.ok)throw Error(value?.message||'Проверьте связь и попробуйте ещё раз.');
 return value;
}
async function request(week,quantity){
 const value=await overviewRpc('crm_master_week_responses',{p_week:week,...(quantity!==undefined?{p_quantity:quantity}:{})});
 if(!Array.isArray(value))throw Error('Не удалось получить ответы.');
 return value;
}
const drafts=new Map();
let readGeneration=0;
let managerTimer;
function messageBlock(name,day){
 return '<aside class="mw-letter"><time>'+uiText(fullDate.format(new Date()))+'</time><h2>Привет, '+uiText(name)+'!</h2>'
  +'<b>Послание от Марковки</b><p>'+uiText(dailyMessage(name,day))+'</p></aside>';
}
function shipmentAndStock(person){
 const counts=shipmentCounts(orders,person,productionReady,isClosed,o=>o.hasWaybill===true||hasSdekNumber(o));
 return '<section class="mw-panel mw-operations" aria-label="Упаковка, отправка и склад">'
  +'<dl class="mw-shipping"><div><dt>К упаковке</dt><dd>'+counts.packing+'</dd><small>Оплачены · без накладной</small></div>'
  +'<div><dt>К отправке</dt><dd>'+counts.shipping+'</dd><small>Оплачены · есть накладная</small></div></dl>'
  +'<button type="button" class="mw-stock" onclick="navigateApp(\'warehouse\')">'+APP_NAV_ICONS.warehouse
  +'<span><b>Склад</b><small data-stock-date>Загружаем остатки…</small></span><span aria-hidden="true">›</span></button></section>';
}
function myTasks(){
 const mine=myTaskName();
 const open=tasks.filter(t=>t&&t.to===mine&&!t.done&&!['capacity_plan','extra_work'].includes(t.kind)).sort(sortTasksByDue);
 return '<section class="mw-panel"><div class="mw-heading"><h2>Мои задачи · '+open.length+'</h2>'
  +'<button type="button" class="btn btn-sm btn-ghost" onclick="navigateApp(\'todos\')">Все задачи</button></div>'
  +(open.length?'<ul class="mw-tasks">'+open.slice(0,3).map(t=>'<li><label><input type="checkbox" data-overview-task="'+uiText(t.id)+'" aria-label="Выполнить задачу: '+uiText(t.text)+'"'+(isPreviewMode?' disabled':'')+'>'
    +'<span>'+uiText(t.text)+(taskDueValue(t)?'<small>'+uiText(taskDueLabel(t))+'</small>':'')+'</span></label></li>').join('')+'</ul>'
   :'<p class="mw-muted">Открытых задач нет.</p>')+'</section>';
}
async function loadWarehouseDate(root,person){
 const node=root.querySelector('[data-stock-date]');
 try{
  const result=await overviewRpc('crm_stock_read',{});
  if(!root.isConnected)return;
  const stamp=lastWarehouseEntry(result,crmProfile?.id||crmProfile?.user_id,isPreviewMode?person:null);
  node.textContent=stamp==null?'Остатки ещё не вносили':'Последнее внесение · '+responseTime.format(stamp);
 }catch(e){if(root.isConnected)node.textContent='Дата внесения пока недоступна';}
}
function masterLayout(person,w){
 const data=summarizeMasterWeek(orders,person,w.start,w.next,CRAFT_STAGES,orderQty,productionReady);
 const stages=data.stages.map(s=>'<div><dt>'+uiText(s.label)+'</dt><dd>'+s.count+'</dd></div>').join('');
 return '<div class="mw-wrap">'+messageBlock(person,w.day)+shipmentAndStock(person)+'<section class="mw-panel"><div class="mw-heading"><h2>План на неделю</h2><small>'+uiText(weekLabel(w.start))+'</small></div>'
  +'<div class="mw-progress"><strong>'+data.made+' из '+data.total+'</strong><span>игрушек сделано по плану</span></div>'
  +(data.total?'<progress aria-label="Игрушек сделано по плану" value="'+data.made+'" max="'+data.total+'"></progress>':'')
  +'<dl class="mw-stages" aria-label="Этапы пошива">'+stages+'</dl>'
  +'<button type="button" class="btn btn-sm btn-secondary" onclick="navigateApp(\'week\')">Открыть мою неделю</button></section>'
  +'<section class="mw-panel"><div class="mw-heading"><h2>Следующая неделя</h2><small>'+uiText(weekLabel(w.next))+'</small></div>'
  +'<p class="mw-muted">Уже назначено: '+data.nextAssigned+' шт.</p>'
  +'<p class="mw-deadline">Ответ до пятницы, '+uiText(dayFormat.format(w.deadline-1))+' в 23:59 по Владивостоку</p>'
  +'<div data-week-response role="status">'+(isPreviewMode?'Мастер здесь отправляет Александре, сколько игрушек готов взять.':'Загружаем ваш ответ…')+'</div></section>'
  +myTasks()+'</div>';
}
function masterResponse(root,w,rows,key){
 const target=root.querySelector('[data-week-response]');
 const saved=rows[0];
 target.removeAttribute('role');
 const savedText=saved?'Отправлено: '+saved.quantity+' шт. · '+responseTime.format(new Date(saved.submitted_at)):'';
 if(!w.canSubmit){
  target.innerHTML='<p class="mw-muted">Приём ответов завершён.</p>'+(saved?'<p class="mw-muted">'+uiText(savedText)+'</p>':'');
  return;
 }
 target.innerHTML='<form class="mw-form"><label>Сколько игрушек готовы взять?<input name="quantity" type="number" min="0" max="30" step="1" inputmode="numeric" required></label>'
  +'<button type="submit" class="btn btn-sm btn-primary">'+(saved?'Обновить ответ':'Отправить Александре')+'</button></form>'
  +'<p class="mw-muted" data-saved role="status"></p><p class="mw-error" role="alert"></p>';
 const form=target.querySelector('form'),input=form.elements.quantity,button=form.querySelector('button');
 const note=target.querySelector('[data-saved]'),error=target.querySelector('.mw-error');
 function showSaved(row){note.textContent=row?'Отправлено: '+row.quantity+' шт. · '+responseTime.format(new Date(row.submitted_at)):'';}
 input.value=drafts.get(key)??saved?.quantity??'';
 showSaved(saved);
 input.addEventListener('input',()=>{drafts.set(key,input.value);error.textContent='';});
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!form.reportValidity()||!root.isConnected)return;
  if(Date.now()>=w.deadline){mount(root);return;}
  button.disabled=true;input.disabled=true;error.textContent='';
  try{
   const submitted=input.valueAsNumber;
   const update=await request(w.key,submitted);
   if(!update[0]||update[0].quantity!==submitted)throw Error('Сервер не подтвердил ответ.');
   if(drafts.get(key)===String(submitted))drafts.delete(key);
   if(!root.isConnected)return;
   showSaved(update[0]);button.textContent='Обновить ответ';
  }catch(err){
   if(root.isConnected)error.textContent='Ответ не отправлен. '+err.message;
  }finally{button.disabled=false;input.disabled=false;}
 });
}
function managerRows(rows){
 return '<ul class="mw-responses">'+rows.map(row=>'<li><b>'+uiText(row.name)+'</b><strong>'+row.quantity+' шт.</strong><time>'+uiText(responseTime.format(new Date(row.submitted_at)))+'</time></li>').join('')+'</ul>';
}
function managerResponse(root,w,rows){
 const current=rows.filter(row=>row.week_start===w.key);
 const past=rows.filter(row=>row.week_start!==w.key);
 const target=root.querySelector('[data-week-response]');
 const expanded=target.querySelector('details')?.open;
 target.removeAttribute('role');
 target.innerHTML=(current.length?managerRows(current):'<p class="mw-muted">Ответов пока нет.</p>')+
  (past.length?'<details '+(expanded?'open':'')+'><summary>Предыдущие недели</summary>'+[...new Set(past.map(row=>row.week_start))].map(week=>'<h3>'+uiText(weekLabel(Date.parse(week+'T00:00:00+10:00')))+'</h3>'+managerRows(past.filter(row=>row.week_start===week))).join('')+'</details>':'');
}
export function mount(root){
 if(!root.isConnected)return;
 clearTimeout(managerTimer);
 const master=role==='master'||role==='director';
 const w=overviewWeeks();
 const person=role==='director'?DIRECTOR_MASTER:(masterName||crmProfile?.name||'Мастер');
 const key=(crmProfile?.id||crmProfile?.user_id||person)+'/'+w.key;
 root.innerHTML=master?masterLayout(person,w):'<section class="mw-panel mw-manager"><div class="mw-heading"><h2>Ответы мастеров на следующую неделю</h2><small>'+uiText(weekLabel(w.next))+'</small></div><div data-week-response role="status">Загружаем ответы…</div></section>';
 if(master){
  loadWarehouseDate(root,person);
  root.onchange=async e=>{
   const field=e.target;
   const task=tasks.find(t=>t&&String(t.id)===field.dataset.overviewTask&&t.to===myTaskName()&&!t.done);
   if(isPreviewMode||!field.checked||!task||!root.isConnected)return;
   field.disabled=true;
   task.done=true;
   const saved=await saveTasks(tasks);
   if(!saved)toast('Задача отмечена на устройстве. Проверьте синхронизацию.');
   if(root.isConnected&&tab==='overview')renderTab('overview');
  };
 }
 if(isPreviewMode)return;
 const generation=++readGeneration;
 async function load(){
  if(!root.isConnected)return;
  try{
   const rows=await request(w.key);
   if(generation!==readGeneration||!root.isConnected)return;
   if(master)masterResponse(root,w,rows,key);else managerResponse(root,w,rows);
  }catch(err){
   if(generation!==readGeneration||!root.isConnected)return;
   const target=root.querySelector('[data-week-response]');
   target.innerHTML='<p class="mw-error" role="alert">'+uiText(err.message)+'</p><button type="button" class="btn btn-sm btn-secondary">Повторить</button>';
   target.querySelector('button').onclick=()=>mount(root);
  }
  if(!master&&generation===readGeneration&&root.isConnected)managerTimer=setTimeout(load,45000);
 }
 load();
}
