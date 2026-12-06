const letterTimeZone='Europe/Moscow';
const letterDayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:letterTimeZone,year:'numeric',month:'2-digit',day:'2-digit'});
const letterWeekdayFormat=new Intl.DateTimeFormat('en-US',{timeZone:letterTimeZone,weekday:'short'});
const greetingFormats=Object.fromEntries(['Asia/Vladivostok','Asia/Irkutsk','Europe/Moscow'].map(timeZone=>[timeZone,{
 date:new Intl.DateTimeFormat('ru-RU',{timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'}),
 hour:new Intl.DateTimeFormat('ru-RU',{timeZone,hour:'2-digit',hourCycle:'h23'})
}]));
const greetingZones=new Map([
 ['даша','Asia/Vladivostok'],['дарья','Asia/Vladivostok'],['света','Asia/Irkutsk'],['светлана','Asia/Irkutsk']
]);
const audiences={master:'Мастера',coo:'Александра',founder:'Дарья'};
const categories={humor:'Юмор',warm:'Тепло',care:'Забота',personal:'Личное'};
const sampleNames={master:'Света',coo:'Саша',founder:'Даша'};
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const selectOptions=(choices,current)=>Object.entries(choices).map(([key,label])=>'<option value="'+key+'"'+(key===current?' selected':'')+'>'+escape(label)+'</option>').join('');

export function personalGreeting(name,now=new Date()){
 const timeZone=greetingZones.get(String(name??'').trim().toLowerCase())||'Europe/Moscow';
 const format=greetingFormats[timeZone];
 const hour=Number(format.hour.format(now));
 return {date:format.date.format(now),text:hour<6?'Доброй ночи':hour<12?'Доброе утро':hour<18?'Добрый день':'Добрый вечер'};
}
function greetingHtml(name,message,now,notice='',preview=false){
 const greeting=personalGreeting(name,now);
 const pair=message?.kind==='pair';
 const label=pair
  ?'<small class="daily-pair-mark"><span class="daily-pair-stars" aria-hidden="true">✧✧</span><span>У этого есть вторая сторона</span><span class="daily-pair-hint">У второй участницы сегодня связанное послание.</span></small>'
  :'<small>Послание от Марковки</small>';
 const signature=!pair&&(message?.signature||(message?.author!=='Марковка'&&message?.author));
 return '<div class="daily-greeting"><time>'+escape(greeting.date)+'</time><h2>'+escape(greeting.text)+', '+escape(name)+'!</h2>'
  +'<div class="daily-letter">'+label
  +(message?.text?'<p>'+escape(message.text)+'</p>'
    +(signature?'<small class="daily-signature">'+escape(signature)+'</small>':'')
    +(preview?'<small class="daily-preview-note">Пример из подборки для мастеров</small>':'')
    :notice)
  +'</div></div>';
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
let masterPreviewCache;
async function masterPreview(now,day){
 if(masterPreviewCache?.day===day)return masterPreviewCache.message;
 const {catalog}=await rpc('crm_daily_letter_admin');
 const weekday=letterWeekdayFormat.format(now);
 const weekend=['Fri','Sat','Sun'].includes(weekday);
 const pool=(catalog?.messages||[]).filter(m=>m.audience==='master'&&m.kind==='ordinary'&&m.enabled&&Boolean(m.weekend)===weekend);
 const dayNumber=Date.parse(day)/86400000;
 const message=pool[dayNumber%pool.length];
 masterPreviewCache={day,message};
 return message;
}
export function mountGreeting(root,name){
 if(!root.isConnected)return;
 clearTimeout(greetingTimer);
 const profile=crmProfile?.id||crmProfile?.user_id;
 const preview=isPreviewMode;
 const previewMaster=preview&&role==='master'&&realRole==='manager';
 let shown;
 function stillCurrent(){
  return root.isConnected&&isPreviewMode===preview&&(crmProfile?.id||crmProfile?.user_id)===profile;
 }
 async function render(){
  if(!stillCurrent())return;
  clearTimeout(greetingTimer);
  const now=new Date();
  // The message day is shared with the server, including paired messages.
  const day=letterDayFormat.format(now);
  if(shown!==day){
   shown=day;
   const cached=!preview&&greetingCache?.profile===profile&&greetingCache.day===day?greetingCache.message:null;
   const canLoad=profile&&(!preview||previewMaster);
   root.innerHTML=greetingHtml(name,cached,now,canLoad?'<small role="status">Загружаем послание…</small>':'<small>Личное послание видно в аккаунте получателя.</small>');
   if(canLoad&&!cached){
    try{
     const message=previewMaster?await masterPreview(now,day):await rpc('crm_daily_letter');
     if(!stillCurrent())return;
     if(letterDayFormat.format(new Date())!==day){render();return;}
     if(!preview&&message?.text)greetingCache={profile,day,message};
     root.innerHTML=greetingHtml(name,message,new Date(),'<small>На сегодня послание пока недоступно.</small>',previewMaster);
    }catch{
     if(!stillCurrent())return;
     root.innerHTML=greetingHtml(name,null,new Date(),'<small role="status">Не удалось загрузить послание.</small><button type="button" class="btn btn-sm btn-ghost daily-retry">Повторить</button>');
     root.querySelector('.daily-retry').onclick=()=>{shown=null;render();};
    }
   }
  }else{
   const greeting=personalGreeting(name,now);
   root.querySelector('time').textContent=greeting.date;
   root.querySelector('h2').textContent=greeting.text+', '+name+'!';
  }
  if(stillCurrent()){
   const stamp=Date.now();
   greetingTimer=setTimeout(render,60000-stamp%60000);
  }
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
 if(pair)return paragraphField('Для Дарьи','founderMessage',item.founderMessage)+paragraphField('Для Александры','cooMessage',item.cooMessage);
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
  kind:'pair',text:item[a+'Message']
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
    if(index<0)rows.push(updated);else rows[index]=pair?{...rows[index],...updated}:updated;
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
