const timeZone='Europe/Moscow';
const dateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'});
const hourFormat=new Intl.DateTimeFormat('ru-RU',{timeZone,hour:'2-digit',hourCycle:'h23'});
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
const audiences={master:'Мастера',coo:'Александра',founder:'Дарья'};
const categories={humor:'Юмор',warm:'Тепло',care:'Забота',personal:'Личное'};
const sampleNames={master:'Света',coo:'Саша',founder:'Даша'};
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const selectOptions=(choices,current)=>Object.entries(choices).map(([key,label])=>'<option value="'+key+'"'+(key===current?' selected':'')+'>'+escape(label)+'</option>').join('');

export function moscowGreeting(now=new Date()){
 const hour=Number(hourFormat.format(now));
 return {day:dayFormat.format(now),date:dateFormat.format(now),text:hour<6?'Доброй ночи':hour<12?'Доброе утро':hour<18?'Добрый день':'Добрый вечер'};
}
function greetingHtml(name,message,now){
 const greeting=moscowGreeting(now);
 return '<div class="daily-greeting"><time>'+escape(greeting.date)+'</time><h2>'+escape(greeting.text)+', '+escape(name)+'!</h2>'+
  (message?.text?'<div class="daily-letter">'+(message.author==='Марковка'?'<small><span class="daily-letter-star" aria-hidden="true">✦</span><span>Послание от Марковки</span></small>':'')+
    '<p>'+escape(message.text)+'</p>'+(message.signature||message.author&&message.author!=='Марковка'?
      '<small class="daily-signature">'+escape(message.signature||message.author)+'</small>':'')+'</div>':'')+'</div>';
}
async function rpc(name,payload={}){
 const response=await sbFetch(SB_URL+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{...sbHeaders(),'Content-Type':'application/json'},body:JSON.stringify(payload)
 });
 const data=await response.json();
 if(!response.ok)throw Error(data?.message||'Проверьте соединение и повторите.');
 return data;
}
let greetingTimer;
let greetingCache;
export function mountGreeting(root,name){
 if(!root.isConnected)return;
 clearTimeout(greetingTimer);
 const profile=crmProfile?.id||crmProfile?.user_id;
 const preview=isPreviewMode;
 let shown;
 async function render(){
  if(!root.isConnected)return;
  const now=new Date();
  const day=moscowGreeting(now).day;
  if(shown!==day){
   shown=day;
   const cached=!preview&&greetingCache?.profile===profile&&greetingCache.day===day?greetingCache.message:null;
   root.innerHTML=greetingHtml(name,cached,now);
   if(!preview&&profile&&!cached){
    try{
     const message=await rpc('crm_daily_letter');
     if(!root.isConnected||isPreviewMode||(crmProfile?.id||crmProfile?.user_id)!==profile)return;
     if(message?.text){
      greetingCache={profile,day,message};
      root.innerHTML=greetingHtml(name,message,new Date());
     }
    }catch{ /* The overview stays usable when a message cannot be loaded. */ }
   }
  }else{
   const heading=root.querySelector('h2');
   if(heading)heading.textContent=moscowGreeting(now).text+', '+name+'!';
  }
  if(root.isConnected)greetingTimer=setTimeout(render,60000-now.getSeconds()*1000-now.getMilliseconds());
 }
 render();
}
function textField(label,name,value,maxLength,required=false){
 return '<label>'+label+'<input name="'+name+'" value="'+escape(value)+'" maxlength="'+maxLength+'"'+(required?' required':'')+'></label>';
}
function paragraphField(label,name,value){
 return '<label>'+label+'<textarea name="'+name+'" rows="3" maxlength="700" required>'+escape(value)+'</textarea></label>';
}
function editorFields(item,pair){
 if(pair)return paragraphField('Для Дарьи','founderMessage',item.founderMessage)+textField('Подпись для Дарьи','founderSignature',item.founderSignature,180)+
  paragraphField('Для Александры','cooMessage',item.cooMessage)+textField('Подпись для Александры','cooSignature',item.cooSignature,180);
 return '<div class="daily-edit-options"><label>Аудитория<select name="audience">'+selectOptions(audiences,item.audience)+'</select></label>'+
  '<label>Категория<select name="category">'+selectOptions(categories,item.category)+'</select></label>'+
  '<label>Тип<select name="kind" aria-label="Тип">'+selectOptions({ordinary:'Обычное',family:'Семейное'},item.kind)+'</select></label></div>'+
  paragraphField('Послание','text',item.text)+textField('Автор','author',item.author,140)+textField('Подпись','signature',item.signature,180)+
  '<label class="daily-enabled"><input type="checkbox" name="weekend"'+(item.weekend?' checked':'')+'> Для пятницы, субботы и воскресенья</label>';
}
function getEditorValue(form,id){
 const fields=new FormData(form);
 const result={id,enabled:fields.has('enabled')};
 for(const [key,value] of fields)if(key!=='enabled')result[key]=key==='weekend'?true:value.trim();
 return result;
}
function previewMarkup(item,pair){
 if(pair)return Object.keys(audiences).filter(a=>a!=='master').map(a=>greetingHtml(sampleNames[a],{
  text:item[a+'Message'],signature:item[a+'Signature']
 })).join('');
 return greetingHtml(sampleNames[item.audience],item);
}
export function mountAdmin(root){
 if(!root.isConnected||role!=='manager'||isPreviewMode)return;
 let state;
 let section='messages';
 let audience='';
 let search='';
 root.innerHTML='<p role="status">Загружаем коллекции…</p>';
 async function initialize(){
  try{
   state=await rpc('crm_daily_letter_admin');
   if(root.isConnected)render();
  }catch(err){
   if(!root.isConnected)return;
   root.innerHTML='<p class="daily-error" role="alert">'+escape(err.message)+'</p><button class="btn btn-sm btn-secondary" type="button">Повторить</button>';
   root.querySelector('button').onclick=initialize;
  }
 }
 async function save(catalog){
  state=await rpc('crm_daily_letter_admin',{p_catalog:catalog,p_version:state.version});
 }
 function render(){
  const pair=section==='pairs';
  root.innerHTML='<section class="mw-panel daily-admin"><p class="mw-muted">Правки к текстам вступают в силу завтра по Москве. Синхронные дни бывают с понедельника по четверг. Частота меняется со следующей недели.</p>'+
    '<div class="daily-tools"><button type="button" class="btn btn-sm btn-secondary" data-section="messages" aria-pressed="'+!pair+'">Послания</button>'+
    '<button type="button" class="btn btn-sm btn-secondary" data-section="pairs" aria-pressed="'+pair+'">Пары</button>'+
    '<button type="button" class="btn btn-sm btn-primary" data-add>'+(pair?'Добавить пару':'Добавить послание')+'</button></div>'+
    (pair?'<form class="daily-frequency"><label>Синхронных дней в неделю <input name="frequency" type="number" min="0" max="4" step="1" value="'+state.catalog.frequency+'" required></label>'+
    '<button type="submit" class="btn btn-sm btn-secondary">Сохранить частоту</button><small role="status" data-frequency-status></small></form>':'')+
    '<div class="daily-filters"><input type="search" aria-label="Найти послание" placeholder="Поиск по тексту" value="'+escape(search)+'">'+
    (pair?'':'<select aria-label="Аудитория">'+selectOptions({'':'Все аудитории',...audiences},audience)+'</select>')+'</div>'+
    '<div data-letter-items></div></section>';
  root.querySelectorAll('[data-section]').forEach(button=>button.onclick=()=>{section=button.dataset.section;search='';render();});
  root.querySelector('[data-add]').onclick=()=>openEditor();
  root.querySelector('input[type=search]').oninput=e=>{search=e.target.value;renderItems();};
  const filter=root.querySelector('select');
  if(filter)filter.onchange=e=>{audience=e.target.value;renderItems();};
  const frequency=root.querySelector('.daily-frequency');
  if(frequency)frequency.onsubmit=async e=>{
   e.preventDefault();
   const note=frequency.querySelector('[data-frequency-status]');
   const button=frequency.querySelector('button');
   button.disabled=true;
   try{await save({...state.catalog,frequency:frequency.elements.frequency.valueAsNumber});note.textContent='Частота сохранена.';}
   catch(err){note.textContent=err.message;}
   finally{button.disabled=false;}
  };
  renderItems();
 }
 function renderItems(){
  const pair=section==='pairs';
  const query=search.trim().toLowerCase();
  const rows=state.catalog[section].filter(item=>
   (pair||!audience||item.audience===audience)&&
   (pair?[item.founderMessage,item.cooMessage]:[item.text,item.author,item.signature]).some(value=>String(value??'').toLowerCase().includes(query)));
  const target=root.querySelector('[data-letter-items]');
  target.innerHTML=rows.length?'<ul class="daily-items">'+rows.map(item=>'<li><div><b>'+escape(pair?item.founderMessage:item.text)+'</b>'+
   '<small>'+escape(pair?item.cooMessage:audiences[item.audience]+' · '+categories[item.category])+
   (item.weekend?' · Пт–вс':'')+(item.enabled?'':' · Отключено')+'</small></div><button type="button" class="btn btn-sm btn-ghost" data-edit="'+escape(item.id)+'">Изменить</button></li>').join('')+'</ul>':'<p class="mw-muted">Посланий по этому выбору нет.</p>';
  target.querySelectorAll('[data-edit]').forEach(button=>button.onclick=()=>openEditor(state.catalog[section].find(item=>item.id===button.dataset.edit)));
 }
 function openEditor(item){
  const pair=section==='pairs',collection=section;
  const base=item||{id:crypto.randomUUID(),enabled:true,audience:audience||'master',category:'humor',kind:'ordinary'};
  const dialog=document.createElement('dialog');
  dialog.className='daily-editor';
  dialog.innerHTML='<form><h2>'+(pair?'Синхронная пара':'Ежедневное послание')+'</h2>'+editorFields(base,pair)+
   '<label class="daily-enabled"><input type="checkbox" name="enabled"'+(base.enabled?' checked':'')+'> Включено</label>'+
   '<details><summary>Предпросмотр</summary><div data-letter-preview></div></details>'+
   '<p class="daily-error" role="alert"></p><div class="daily-tools"><button type="button" class="btn btn-sm btn-secondary" data-cancel>Отмена</button>'+
   '<button type="submit" class="btn btn-sm btn-primary">Сохранить</button></div></form>';
  const form=dialog.querySelector('form');
  const error=dialog.querySelector('.daily-error');
  const preview=dialog.querySelector('[data-letter-preview]');
  const draw=()=>{preview.innerHTML=previewMarkup(getEditorValue(form,base.id),pair);};
  form.oninput=draw;
  form.onsubmit=async e=>{
   e.preventDefault();
   const updated=getEditorValue(form,base.id);
   if(!pair&&updated.kind==='family'&&updated.audience==='master'){error.textContent='Семейные послания доступны только Александре или Дарье.';return;}
   const submit=form.querySelector('[type=submit]');
   submit.disabled=true;
   try{
    const rows=state.catalog[collection].slice();
    const index=rows.findIndex(row=>row.id===base.id);
    if(index<0)rows.push(updated);else rows[index]=updated;
    await save({...state.catalog,[collection]:rows});
    dialog.close();
    if(root.isConnected)renderItems();
   }catch(err){error.textContent=err.message;}
   finally{submit.disabled=false;}
  };
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  draw();
  dialog.showModal();
 }
 initialize();
}
