const timeZone='Asia/Vladivostok';
const dayMs=86400000;
const dayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone,day:'numeric',month:'short'});
const responseTime=new Intl.DateTimeFormat('ru-RU',{timeZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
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
export function shipmentOrders(list,person,isReady,isPaid,hasWaybill){
 const groups={packing:[],shipping:[],awaitingPayment:[]};
 for(const o of list){
  if(o.master!==person||!['ready','planned'].includes(o.status)||!isReady(o))continue;
  const group=!isPaid(o)?'awaitingPayment':hasWaybill(o)?'shipping':'packing';
  groups[group].push(o);
 }
 return groups;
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
function shipmentAndStock(person,showStock){
 const groups=shipmentOrders(orders,person,productionReady,isClosed,o=>o.hasWaybill===true||hasSdekNumber(o));
 const lists=[
  [groups.packing,'К упаковке','Оплачены · без накладной'],
  [groups.shipping,'К отправке','Оплачены · есть накладная'],
  [groups.awaitingPayment,'Готовы · ждут оплаты',groups.awaitingPayment.length?'Пока не упаковывать':'','mw-shipping-waiting']
 ].map(([list,label,hint,style])=>'<details'+(style?' class="'+style+'"':'')+'><summary><span class="mw-shipping-title">'+label+'</span>'
   +'<span class="mw-shipping-count">'+list.length+'</span>'+(hint?'<small>'+hint+'</small>':'')+'</summary>'
   +(list.length?'<ul class="mw-shipping-orders">'+list.map(o=>'<li><button type="button" data-id="'+uiText(o.id)+'" onclick="jumpTo(this.dataset.id)">'
     +'<span>'+uiText(o.num||'Заказ без номера')+'</span><small>'+uiText(orderToyLabel(o))+'</small></button></li>').join('')+'</ul>'
     :'<p class="mw-muted">Нет заказов</p>')+'</details>').join('');
 return '<section class="mw-panel mw-operations" aria-label="Оплата, упаковка и отправка"><div class="mw-shipping">'+lists+'</div>'
  +(showStock?'<button type="button" class="mw-stock" onclick="navigateApp(\'warehouse\')">'+APP_NAV_ICONS.warehouse
  +'<span><b>Склад</b><small data-stock-date>Загружаем остатки…</small></span><span aria-hidden="true">›</span></button>':'')+'</section>';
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
 if(!node)return;
 try{
  const result=await overviewRpc('crm_stock_read',{});
  if(!root.isConnected)return;
  const stamp=lastWarehouseEntry(result,crmProfile?.id||crmProfile?.user_id,isPreviewMode?person:null);
  const owner=isPreviewMode?result.people.find(p=>p.name===person)?.id:(crmProfile?.id||crmProfile?.user_id);
  const ownWarehouse=result.warehouses.find(w=>w.owner_id===owner)?.id;
  const active=new Set((result.assignments||[]).filter(a=>a.warehouse_id===ownWarehouse&&a.active).map(a=>a.material_id));
  const pending=(result.purchases||[]).filter(p=>p.warehouse_id===ownWarehouse&&!p.received_at&&active.has(p.material_id));
  const awaiting=pending.length;
  node.textContent=stamp==null?'Остатки ещё не вносили':'Последнее внесение · '+responseTime.format(stamp);
  const ordered=root.querySelector('[data-stock-orders]');
  if(ordered&&awaiting){
   const names=new Map((result.materials||[]).map(m=>[m.id,m.name]));
   ordered.hidden=false;
   ordered.innerHTML='<div class="mw-receipts-head"><div><h2>Заказано для вас · '+awaiting+'</h2><p>Когда товар придёт, отметьте полученное количество.</p></div>'
    +(isPreviewMode?'':'<button type="button" class="btn btn-sm btn-primary" onclick="window.stockReceiveOnMount=true;navigateApp(\'warehouse\')">Принять пришедшее</button>')+'</div>'
    +'<details class="mw-receipts-list"><summary>Посмотреть заказанные позиции</summary><ul>'+pending.map(p=>'<li><span>'+uiText(names.get(p.material_id)||'Материал')+'</span><small>'+uiText(new Date(p.ordered_at).toLocaleDateString('ru',{day:'numeric',month:'short'}))+'</small></li>').join('')+'</ul></details>';
  }
 }catch(e){if(root.isConnected)node.textContent='Дата внесения пока недоступна';}
}
function masterLayout(person,w){
 const selfSchedules=role==='director';
 const data=summarizeMasterWeek(orders,person,w.start,w.next,CRAFT_STAGES,orderQty,productionReady);
 const stages=data.stages.filter(s=>s.count>0).map(s=>'<div><dt>'+uiText(s.label)+'</dt><dd>'+s.count+'</dd></div>').join('');
 return '<div class="mw-wrap"><details class="mw-panel mw-week-plan"'+(selfSchedules?'':' open')+'><summary><span>План на неделю</span><small>'+data.made+' из '+data.total+' готово</small></summary><p class="mw-muted">'+uiText(weekLabel(w.start))+'</p>'
  +'<div class="mw-progress"><strong>'+data.made+' из '+data.total+'</strong><span>игрушек сделано по плану</span></div>'
  +(data.total?'<progress aria-label="Игрушек сделано по плану" value="'+data.made+'" max="'+data.total+'"></progress>':'')
  +(stages?'<dl class="mw-stages" aria-label="Этапы пошива">'+stages+'</dl>':'')
  +'<button type="button" class="btn btn-sm btn-ghost mw-week-link" onclick="navigateApp(\'week\')">Открыть мою неделю</button></details>'
  +shipmentAndStock(person,!selfSchedules)
  +(selfSchedules?'':'<section class="mw-panel mw-receipts" data-stock-orders hidden></section>')
  +(selfSchedules?'':'<section class="mw-panel"><div class="mw-heading"><h2>Следующая неделя</h2><small>'+uiText(weekLabel(w.next))+'</small></div>'
  +'<p class="mw-muted">Уже назначено: '+data.nextAssigned+' шт.</p>'
  +'<p class="mw-deadline">Ответ до пятницы, '+uiText(dayFormat.format(w.deadline-1))+' в 23:59 по Владивостоку</p>'
  +'<div data-week-response role="status">'+(isPreviewMode?'Мастер здесь отправляет Александре, сколько игрушек готов взять.':'Загружаем ваш ответ…')+'</div></section>')
  +(selfSchedules?'<div><button type="button" class="btn btn-sm btn-secondary" onclick="navigateApp(\'stats\')">Финансы недели</button></div>':'')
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
 if(isPreviewMode||role==='director')return;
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
