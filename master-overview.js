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
function weekLabel(start){
 return dayFormat.format(start)+' — '+dayFormat.format(start+7*dayMs-1);
}
function dailyMessage(name,day){
 const shift=[...name].reduce((n,c)=>n+c.codePointAt(0),0);
 return messages[((day+shift)%messages.length+messages.length)%messages.length];
}
async function request(week,quantity){
 const r=await sbFetch(SB_URL+'/rest/v1/rpc/crm_master_week_responses',{
  method:'POST',headers:{...sbHeaders(),'Content-Type':'application/json'},
  body:JSON.stringify({p_week:week,...(quantity!==undefined?{p_quantity:quantity}:{})})
 });
 const value=await r.json();
 if(!r.ok||!Array.isArray(value))throw Error(value?.message||'Проверьте связь и попробуйте ещё раз.');
 return value;
}
const drafts=new Map();
let readGeneration=0;
let managerTimer;
function messageBlock(name,day){
 return '<aside class="mw-letter"><time>'+uiText(fullDate.format(new Date()))+'</time><h2>Привет, '+uiText(name)+'!</h2>'
  +'<b>Послание от Марковки</b><p>'+uiText(dailyMessage(name,day))+'</p></aside>';
}
function masterLayout(person,w){
 const data=summarizeMasterWeek(orders,person,w.start,w.next,CRAFT_STAGES,orderQty,productionReady);
 const stages=data.stages.map(s=>'<div><dt>'+uiText(s.label)+'</dt><dd>'+s.count+'</dd></div>').join('');
 return '<div class="mw-wrap">'+messageBlock(person,w.day)+'<section class="mw-panel"><div class="mw-heading"><h2>План на неделю</h2><small>'+uiText(weekLabel(w.start))+'</small></div>'
  +'<div class="mw-progress"><strong>'+data.made+' из '+data.total+'</strong><span>игрушек сделано по плану</span></div>'
  +(data.total?'<progress aria-label="Игрушек сделано по плану" value="'+data.made+'" max="'+data.total+'"></progress>':'')
  +'<dl class="mw-stages" aria-label="Этапы пошива">'+stages+'</dl>'
  +'<button type="button" class="btn btn-sm btn-secondary" onclick="navigateApp(\'week\')">Открыть мою неделю</button></section>'
  +'<section class="mw-panel"><div class="mw-heading"><h2>Следующая неделя</h2><small>'+uiText(weekLabel(w.next))+'</small></div>'
  +'<p class="mw-muted">Уже назначено: '+data.nextAssigned+' шт.</p>'
  +'<p class="mw-deadline">Ответ до пятницы, '+uiText(dayFormat.format(w.deadline-1))+' в 23:59 по Владивостоку</p>'
  +'<div data-week-response role="status">'+(isPreviewMode?'Мастер здесь отправляет Александре, сколько игрушек готов взять.':'Загружаем ваш ответ…')+'</div></section>'
  +'</div>';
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
 const master=role==='master';
 const w=overviewWeeks();
 const person=masterName||crmProfile?.name||'Мастер';
 const key=(crmProfile?.id||crmProfile?.user_id||person)+'/'+w.key;
 root.innerHTML=master?masterLayout(person,w):'<section class="mw-panel mw-manager"><div class="mw-heading"><h2>Ответы мастеров на следующую неделю</h2><small>'+uiText(weekLabel(w.next))+'</small></div><div data-week-response role="status">Загружаем ответы…</div></section>';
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
