/* Isolated warehouse module: never writes orders, finance, tasks or their dirty queue. */
(function(global){
'use strict';
const units=['м','см','кг','г','шт.','упаковка'];
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=s=>{if(String(s).trim()==='')throw Error('Введите количество');const n=Number(String(s).replace(',','.'));if(!Number.isFinite(n)||n<0||Math.abs(n*1000-Math.round(n*1000))>0.00001)throw Error('Количество должно быть неотрицательным, до 3 знаков после запятой');return n;};
const stockLevels={
 none:{label:'Нет в наличии',range:'0 м',upper:0},
 very_low:{label:'Очень мало',range:'есть остаток, меньше 0,5 м',upper:0.5},
 low:{label:'Мало',range:'от 0,5 м, меньше 1 м',upper:1},
 normal:{label:'Нормально',range:'от 1 до 2 м',upper:2},
 high:{label:'Много',range:'больше 2 м',upper:Infinity}
};
const fabricBounds={very_low:[0.001,0.499],low:[0.5,0.999],normal:[1,2],high:[2.001,Infinity]};
const printBounds={very_low:[1,10],low:[11,20],normal:[21,49],high:[50,Infinity]};
const printRanges={
 none:{range:'0 шт.',upper:0},
 very_low:{range:'1–10 шт.',upper:10},
 low:{range:'11–20 шт.',upper:20},
 normal:{range:'21–49 шт.',upper:49},
 high:{range:'от 50 шт.',upper:Infinity}
};
const plushLevels={
 low:{label:'Надо заказать',range:'хватит меньше чем на 5 зайчиков'},
 high:{label:'Ещё есть',range:'хватит на 5+ зайчиков'}
};
function belowMinimum(balance,minimum,unit,scale){
 if(scale==='plush'&&balance.stock_level)return balance.stock_level==='low';
 if(minimum==null)return false;
 if(balance.stock_level){
  if(unit==='шт.')return printRanges[balance.stock_level].upper<Number(minimum);
  const upper=stockLevels[balance.stock_level].upper;
  return upper<minimum||(upper===Number(minimum)&&balance.stock_level!=='normal');
 }
 return Number(balance.quantity)<Number(minimum);
}
const status=(balance,assignment,days,unit,scale)=>!balance?'unknown':Date.now()-Date.parse(balance.checked_at)>days*86400000?'stale':belowMinimum(balance,assignment.minimum,unit,scale)?'low':'ok';
const fmt=n=>n==null?'Не проверено':Number(n).toLocaleString('ru-RU');
const shortDate=s=>new Date(s).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
const date=s=>s?new Date(s).toLocaleString('ru-RU',{day:'numeric',month:'short',year:'numeric'}):'Ещё не было';
let data=null,view='overview',selected='',error='',loading=false,busy=false,pending=null,draft={},search='',category='',includeArchive=false,older=[],ownerKey='';
let editingStock='', overviewWarehouse='', purchaseOnMount=false, receiptOnMount=null;
let previewMaster=false,saveNotice=null,overviewSearch='',onlyPurchases=false;
const collapsedGroups=new Set();
const host=()=>document.querySelector('#warehouse-root');
const el=id=>document.getElementById('wh-'+id);
const button=(text,action,attrs='')=>`<button type="button" class="btn" data-action="${action}" ${attrs}>${text}</button>`;
const option=(id,name,current)=>`<option value="${escape(id)}" ${id===current?'selected':''}>${escape(name)}</option>`;
function stockScale(material,stock=data){
 if(!material)return '';
 const name=stock.categories.find(c=>c.id===material.category_id)?.name.trim().toLowerCase();
 if(material.unit==='шт.'&&name==='полиграфия'&&stock.print_stock_level_supported===true)return 'print';
 if(material.unit!=='м'||stock.stock_level_supported!==true)return '';
 if(stock.plush_stock_level_supported===true&&material.name.trim().toLowerCase().startsWith('плюш'))return 'plush';
 return (name==='букле'?stock.boucle_stock_level_supported===true:['ткани одежда','ткани для одежды'].includes(name))?'fabric':'';
}
function levelFromBalance(balance,scale){
 if(scale==='plush'){
  if(Object.hasOwn(plushLevels,balance?.stock_level))return balance.stock_level;
  return balance?.quantity!=null&&Number(balance.quantity)===0?'low':'';
 }
 if(balance?.stock_level)return balance.stock_level;
 if(balance?.quantity==null||String(balance.quantity).trim()==='')return '';
 const qty=Number(balance.quantity);
 if(scale==='print')return Object.keys(printRanges).find(level=>qty<=printRanges[level].upper);
 return qty===0?'none':qty<0.5?'very_low':qty<1?'low':qty<=2?'normal':'high';
}
function levelText(value,scale,showRange=false){
 const level=(scale==='plush'?plushLevels:stockLevels)[value];
 if(!level)return 'Не проверено';
 const range=scale==='print'?printRanges[value].range:level.range;
 return showRange?level.label+' · '+range:level.label;
}
function balanceText(balance,unit,scale=''){
 if(balance?.stock_level)return levelText(balance.stock_level,scale,scale==='print');
 if((unit==='м'||scale)&&balance?.quantity!=null&&Number(balance.quantity)===0)return levelText('none',scale==='plush'?'':scale,scale==='print');
 return balance?.quantity==null?'Не проверено':fmt(balance.quantity)+(unit?' '+unit:'');
}
function levelSelect(attrs,current,scale,compact=false){
 const levels=scale==='plush'?plushLevels:stockLevels;
 return `<select ${attrs}>${option('','Оценить остаток',current)}${Object.keys(levels).map(value=>option(value,levelText(value,scale,!compact||scale!=='fabric'),current)).join('')}</select>`;
}
async function rpc(name,payload){const r=await sbFetch(SB_URL+'/rest/v1/rpc/'+name,{method:'POST',headers:{...sbHeaders(),'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok){const e=Error(d.message||'Не удалось сохранить');e.confirmed=r.status>=400&&r.status<500&&![408,429].includes(r.status);throw e;}return d;}
function pendingStore(action,value,key=ownerKey){return new Promise((resolve,reject)=>{const req=indexedDB.open('markovtoys-warehouse',1);req.onupgradeneeded=()=>req.result.createObjectStore('pending');req.onerror=()=>reject(Error('Не удалось открыть хранилище запроса. Сохранение не отправлено'));req.onsuccess=()=>{const db=req.result,tx=db.transaction('pending',action==='get'?'readonly':'readwrite'),store=tx.objectStore('pending');const r=action==='get'?store.get(key):action==='put'?store.put(value,key):store.delete(key);let result;r.onsuccess=()=>result=r.result;tx.oncomplete=()=>{db.close();resolve(result)};tx.onerror=()=>{db.close();reject(Error('Не удалось сохранить подтверждение запроса на устройстве'))};};});}
function warehousePeople(){return data.people.filter(p=>p.name!==DIRECTOR_MASTER);}
function own(w){return data.people.find(p=>p.id===w.owner_id)?.name||'Мастер';}
function warehouse(){return data.warehouses.find(w=>w.id===selected)||data.warehouses[0];}
function rows(w){return data.assignments.filter(a=>a.warehouse_id===w?.id&&a.active).map(a=>({a,m:data.materials.find(m=>m.id===a.material_id),b:data.balances.find(b=>b.warehouse_id===w.id&&b.material_id===a.material_id)})).filter(r=>r.m?.active);}
function session(w){return data.sessions.find(s=>s.warehouse_id===w?.id&&!s.completed_at);}
function last(w){return data.sessions.filter(s=>s.warehouse_id===w.id&&s.completed_at).sort((a,b)=>b.completed_at.localeCompare(a.completed_at))[0];}
function due(w){const l=last(w);return l?Date.parse(l.completed_at)+w.interval_days*86400000:null;}
function summary(w){const rs=rows(w),valid=rs.filter(({b,a,m})=>!['unknown','stale'].includes(status(b,a,w.interval_days,m.unit,stockScale(m)))).length;return `${valid} из ${rs.length} актуальны · полная проверка: ${date(last(w)?.completed_at)}`;}
async function load(reconcile=false){
 if(loading)return;
 const key=ownerKey;loading=true;error='';paint();
 try{
  const next=await rpc('crm_stock_read',{});if(key!==ownerKey)return;
  data=next;
  if(!data.warehouses.some(w=>w.id===selected))selected=data.warehouses[0]?.id||'';
  if(reconcile){
   const stock=rows(warehouse());
   for(const [id,entry] of Object.entries(draft)){
    const item=stock.find(r=>r.m.id===id);
    if(!item){delete draft[id];continue;}
    const fresh=lineVersions(item),old=entry.baseline;
    if(old&&['version','assignment_version','material_version'].some(k=>fresh[k]!==old[k])){
     draft[id]={...entry,baseline:null,checked:false};
    }
   }
   saveNotice=null;
  }
 }catch(e){if(key===ownerKey)error='Склад пока недоступен. '+e.message;}
 finally{if(key===ownerKey){loading=false;paint();}}
}
async function mount(){
 const key=crmProfile?.id||crmProfile?.user_id||'';
 if(key!==ownerKey){data=null;pending=null;draft={};editingStock='';saveNotice=null;overviewSearch='';overviewWarehouse='';onlyPurchases=false;collapsedGroups.clear();previewMaster=false;busy=false;loading=false;older=[];view='overview';ownerKey=key;}
 const receipt=receiptOnMount;
 receiptOnMount=null;
 if(purchaseOnMount){view='overview';overviewSearch='';overviewWarehouse='';onlyPurchases=true;purchaseOnMount=false;}
 if(receipt)view='receipts';
 if(global.stockReceiveOnMount){view='receive';global.stockReceiveOnMount=false;}
 const h=host();if(!h)return;
 h.onclick=click;h.oninput=input;h.onchange=change;h.addEventListener('toggle',rememberGroup,true);
 paint();
 try{
  const restored=await pendingStore('get');if(key!==ownerKey)return;
  if(!busy){
   pending=restored||null;
   recoverInventoryDraft(pending);
   if(pending?.payload.op==='purchase_received')view='receipts';
   if(pending?.payload.op==='stock_arrival'&&pending.payload.items?.some(item=>item.ordered_at))view='receive';
   if(pending&&(pending.queuedItems||pending.payload.op==='inventory')){selected=pending.payload.warehouse_id;view='masters';}
  }
 }catch(e){if(key!==ownerKey)return;error=e.message;}
 paint();
 await load();
 if(key===ownerKey&&data&&!data.admin&&view==='overview'&&pendingPurchases(data).length){view='receive';paint();}
 if(receipt?.material&&key===ownerKey&&host()&&data?.admin&&!pending&&!error){
  const entry=pendingPurchases(data).find(({w,m})=>w.id===receipt.warehouse&&m.id===receipt.material);
  if(entry)receiveDialog(entry);
 }
}
function rememberGroup(e){
 const group=e.target;
 if(!group.dataset?.whGroup||!group.isConnected||group.dataset.filtered)return;
 if(group.open)collapsedGroups.delete(group.dataset.whGroup);
 else collapsedGroups.add(group.dataset.whGroup);
}
function groupStart(category,count,scope,filtered=false){
 const key=scope+':'+category.id;
 return `<details class="wh-group" data-wh-group="${escape(key)}" ${filtered?'data-filtered="true"':''} ${filtered||!collapsedGroups.has(key)?'open':''}><summary><b>${escape(category.name)}</b><span>${count}</span></summary>`;
}
function saveFeedback(){
 const notice=pending?{type:'error',title:'Сохранение не подтверждено',text:'Данные остались на этом устройстве. Повтор отправит тот же запрос без дублей.',action:'retry',label:'Повторить сохранение'}:saveNotice;
 if(busy&&(pending||saveNotice))return '<div class="wh-save-feedback"><div class="wh-save-card" role="status"><strong>Сохраняем остатки…</strong></div></div>';
 if(!notice)return '';
 return `<div class="wh-save-feedback"><div class="wh-save-card wh-save-${notice.type}" role="${notice.type==='error'?'alert':'status'}"><strong>${escape(notice.title)}</strong>${notice.text?`<p>${escape(notice.text)}</p>`:''}<div class="wh-save-actions">${notice.action?button(notice.label,notice.action):''}${pending?'':button('Закрыть','dismiss-save')}</div></div></div>`;
}
function paint(){const h=host();if(!h)return;if(isPreviewMode){h.innerHTML='<div class="card wh-box">Склад открывается только в собственном аккаунте. Режим просмотра не используется для проверки прав.</div>';return;}
 h.innerHTML=`<div class="wh-message ${error==='Сохранено на сервере'?'wh-success':''}" role="status">${loading?'Загрузка склада…':busy?'Сохраняем…':escape(error)}</div>`+saveFeedback();
 if(!data){h.innerHTML+=button('Повторить загрузку','reload');return;}
 if(data.admin&&previewMaster){
   h.innerHTML+=`<div class="wh-preview"><b>Вид мастера · только просмотр</b>${button('Вернуться','close-preview')}</div>`+master(true);
   hydratePhotos();
   return;
 }
 const awaiting=data.admin?0:pendingPurchases(data).length;
 h.innerHTML+=`<div class="wh-navigation"><nav class="wh-tabs" aria-label="Разделы склада">${data.admin
   ?[['overview','Обзор'],['materials','Материалы'],['masters','По мастерам'],['receipts','Поставки'],['history','История']].map(([id,t])=>button(t,'view',`data-view="${id}" aria-pressed="${view===id}"`)).join('')
   :[['masters','Мой склад'],['receive','Принять товар'+(awaiting?' · '+awaiting:'')]].map(([id,t])=>button(t,'view',`data-view="${id}" aria-pressed="${(view==='receive'?'receive':'masters')===id}"`)).join('')}</nav><button type="button" class="wh-reload" data-action="reload" aria-label="Обновить данные" title="Обновить данные">↻</button></div>`;
 h.innerHTML+=data.admin?(view==='materials'?catalog():view==='history'?history():view==='masters'?master():view==='receipts'?receipts():overview()):(view==='receive'?masterReceipts():master());
 h.querySelectorAll('button,input,select,textarea').forEach(n=>{if(busy||pending||loading)n.disabled=n.dataset.action!=='retry'||busy||loading;});
 hydratePhotos();
}
function coverage(list){
 const counts=[0,0,0,0],states=['ok','low','stale','unknown'];
 for(const {a,b,w,m} of list)counts[states.indexOf(status(b,a,w.interval_days,m.unit,stockScale(m)))]++;
 const labels=['Проверены','Ниже минимума','Пора проверить','Нет данных'];
 return list.length?`<div class="wh-coverage"><div class="wh-meter" aria-hidden="true">${counts.map((n,i)=>n?`<span class="wh-tone-${i}" style="flex:${n}"></span>`:'').join('')}</div><div class="wh-legend">${labels.map((label,i)=>`<span><i class="wh-tone-${i}"></i>${label} <b>${counts[i]}</b></span>`).join('')}</div></div>`:'<p class="muted">Назначьте материалы мастерам, чтобы увидеть сводку остатков.</p>';
}
function needsPurchase(balance,assignment,unit,scale){
 if(!balance)return false;
 if(scale==='plush'&&balance.stock_level)return balance.stock_level==='low';
 if(belowMinimum(balance,assignment.minimum,unit,scale))return true;
 if(balance.stock_level)return assignment.minimum==null&&['very_low','low'].includes(balance.stock_level);
 return Number(balance.quantity)===0;
}
function stockIndex(stock){
 const people=new Map(stock.people.map(p=>[p.id,p.name]));
 const warehouses=stock.warehouses.map(w=>({...w,name:people.get(w.owner_id)||'Мастер'}))
  .sort((a,b)=>a.name.localeCompare(b.name,'ru'));
 const byMaterial=new Map(stock.materials.filter(m=>m.active).map(m=>[m.id,{m,byWarehouse:new Map()}]));
 const balances=new Map(stock.balances.map(b=>[b.warehouse_id+':'+b.material_id,b]));
 const purchases=new Map((stock.purchases||[]).map(p=>[p.warehouse_id+':'+p.material_id,p]));
 for(const a of stock.assignments){
  if(!a.active)continue;
  const entry=byMaterial.get(a.material_id);
  if(!entry)continue;
  const key=a.warehouse_id+':'+a.material_id;
  const b=balances.get(key),p=purchases.get(key);
  entry.byWarehouse.set(a.warehouse_id,{a,b,p,short:needsPurchase(b,a,entry.m.unit,stockScale(entry.m,stock))&&(!p||!!p.received_at)});
 }
 return {warehouses,entries:[...byMaterial.values()].sort((a,b)=>compareMaterials(a.m,b.m))};
}
function overviewRows(matrix=stockIndex(data)){
 const warehouses=matrix.warehouses.filter(w=>!overviewWarehouse||w.id===overviewWarehouse);
 const query=overviewSearch.trim().toLowerCase().replace(/^[hн№]\s*(?=\d)/u,'н');
 const materials=matrix.entries.filter(({m,byWarehouse})=>`${m.name} ${m.sku}`.toLowerCase().includes(query)&&
  (!overviewWarehouse||byWarehouse.has(overviewWarehouse))&&(!onlyPurchases||warehouses.some(w=>byWarehouse.get(w.id)?.short)));
 if(!materials.length)return '<p class="wh-empty">'+(onlyPurchases?'Нет остатков к пополнению.':'Материалы не найдены.')+'</p>';
 const head='<thead><tr><th scope="col">Материал</th>'+warehouses.map(w=>`<th scope="col">${escape(w.name)}</th>`).join('')+'<th scope="col">Закупка</th></tr></thead>';
 return orderedCategories().map(c=>{
  const group=materials.filter(({m})=>m.category_id===c.id);
  if(!group.length)return '';
  return groupStart(c,group.length,'overview',!!query||onlyPurchases||!!overviewWarehouse)+
   `<div class="wh-table-scroll" role="region" aria-label="Остатки: ${escape(c.name)}" tabindex="0"><table class="wh-matrix">${head}<tbody>`+
   group.map(({m,byWarehouse})=>{
    const cells=warehouses.map(w=>{
     const stock=byWarehouse.get(w.id);
     if(!stock)return '<td><span aria-label="Не назначено">—</span></td>';
     const {a,b,p,short}=stock;
     const stale=status(b,a,w.interval_days,m.unit,stockScale(m))==='stale';
     const label=short?'К закупке':stale?'Пора проверить':'';
     return `<td class="${short?'wh-matrix-short':stale?'wh-matrix-stale':''}"><button type="button" class="wh-stock-person" data-action="select" data-id="${w.id}" data-material="${m.id}"
      aria-label="${escape(w.name+' '+balanceText(b,m.unit,stockScale(m))+(label?', '+label:''))}">
      <strong>${escape(balanceText(b,m.unit,stockScale(m)))}</strong>${label?`<small>${label}</small>`:''}</button>${purchaseLabel(p)}</td>`;
    }).join('');
    return `<tr class="wh-overview-row"><th scope="row">${escape(m.name)}</th>${cells}<td>${procurement(m,true)||'—'}</td></tr>`;
   }).join('')+'</tbody></table></div></details>';
 }).join('');
}
function overview(){
 const all=data.warehouses.flatMap(w=>rows(w).map(r=>({...r,w})));
 const matrix=stockIndex(data);
 const count=matrix.entries.filter(({byWarehouse})=>matrix.warehouses.some(w=>(!overviewWarehouse||w.id===overviewWarehouse)&&byWarehouse.get(w.id)?.short)).length;
 return `<section class="wh-panel wh-overview-summary">${coverage(all)}</section>
 <div class="wh-overview-tools"><input id="wh-overview-search" type="search" aria-label="Найти позицию на складе" placeholder="Название или артикул" value="${escape(overviewSearch)}">
 <select id="wh-overview-warehouse" aria-label="Мастер в таблице">${option('','Все мастера',overviewWarehouse)}${matrix.warehouses.map(w=>option(w.id,w.name,overviewWarehouse)).join('')}</select>
 <label class="wh-check"><input id="wh-purchases-only" type="checkbox" ${onlyPurchases?'checked':''}> К закупке · ${count}</label></div>
 <div id="wh-overview-list">${overviewRows(matrix)}</div>
 <div class="wh-overview-actions">${button('Назначить материалы','assign')}</div><details class="wh-overview-people"><summary>Склады мастеров</summary><div class="wh-list">${warehousePeople().map(p=>{
   const w=data.warehouses.find(w=>w.owner_id===p.id);
   return `<article class="wh-person-row"><div><b>${escape(p.name)}</b><p>${w?escape(summary(w)):'Материалы ещё не назначены'}</p></div>${w?button('Открыть остатки','select',`data-id="${w.id}"`):button('Назначить материалы','assign',`data-person="${p.id}"`)}</article>`;
 }).join('')}</div></details>`;
}
let purchasePreviewRequest=null;
let purchaseOverviewPending=null;
function openPurchases(){
 purchaseOnMount=true;
 navigateApp('warehouse');
}
function openReceipts(warehouse='',material=''){
 receiptOnMount={warehouse,material};
 navigateApp('warehouse');
}
function pendingPurchases(stock){
 const matrix=stockIndex(stock);
 return matrix.entries.flatMap(({m,byWarehouse})=>matrix.warehouses.flatMap(w=>{
  const row=byWarehouse.get(w.id);
  return row?.p&&!row.p.received_at?[{...row,w,m}]:[];
 })).sort((x,y)=>x.p.ordered_at.localeCompare(y.p.ordered_at));
}
function receiptRows(list,action){
 if(!list.length)return '<p class="mw-muted">Нет ожидаемых поставок.</p>';
 return '<ul class="wh-purchase-preview wh-receipt-list">'+list.map(({w,m,p})=>
  `<li><div><b>${escape(m.name)}</b><small>${escape(w.name)} · Заказано ${date(p.ordered_at)}</small></div>
  <div class="wh-receipt-actions">${button('Принять',action,`data-warehouse="${escape(w.id)}" data-material="${escape(m.id)}" aria-label="Принять: ${escape(m.name)}, ${escape(w.name)}"`)}
  ${data.admin&&data.purchase_accounted_supported?button('Уже учтено','purchase-accounted',`data-warehouse="${escape(w.id)}" data-material="${escape(m.id)}" aria-label="Убрать из ожидаемых без изменения остатка: ${escape(m.name)}, ${escape(w.name)}"`):''}</div></li>`
 ).join('')+'</ul>';
}
function receipts(){
 const list=pendingPurchases(data);
 return '<section class="wh-panel"><h2>Уже заказанные позиции · '+list.length+'</h2>'+(data.purchase_accounted_supported?'<p class="muted">Если товар уже внесли в остаток раньше, нажмите «Уже учтено». Остаток не изменится, позиция исчезнет из ожидающих приёмки.</p>':'')+receiptRows(list,'receive-purchase')+'</section>';
}
function masterReceipts(){
 const w=warehouse(),list=pendingPurchases(data).filter(entry=>entry.w.id===w?.id);
 if(!data.stock_arrivals_supported)return '<section class="wh-panel"><h2>Принять товар</h2><p class="wh-empty">Приёмка пока недоступна. Сообщите Александре.</p></section>';
 return '<section class="wh-panel wh-master-receipts"><h2>Принять товар · '+list.length+'</h2>'
  +'<p class="muted">Товары, которые Александра отметила как заказанные для вас. Укажите, сколько пришло; остаток на складе обновится после сохранения.</p>'
  +(list.length?'<div class="wh-receive-list">'+list.map(({w,m,p,b})=>`<article class="wh-receive-item">
    <div><b>${escape(m.name)}</b><small>Заказано ${date(p.ordered_at)} · Сейчас: ${escape(balanceText(b,m.unit,stockScale(m)))}</small></div>
    ${button('Принять', 'receive-ordered',`data-warehouse="${escape(w.id)}" data-material="${escape(m.id)}" aria-label="Принять: ${escape(m.name)}"`)}
   </article>`).join('')+'</div>':'<p class="wh-empty">Сейчас нет товаров, ожидающих приёмки.</p>')+'</section>';
}
async function mountPurchasePreview(root,onCount,orderedRoot){
 if(!root.isConnected||role!=='manager'||isPreviewMode)return;
 root.innerHTML='<div class="mw-heading"><h2>К закупке</h2><button type="button" class="btn btn-sm btn-secondary" data-open-stock>Открыть склад</button></div><div class="mw-muted" data-preview-message role="status"></div><div data-preview-stock role="status">Загружаем остатки…</div>';
 root.querySelector('[data-open-stock]').onclick=()=>navigateApp('warehouse');
 const content=root.querySelector('[data-preview-stock]');
 try{
  if(!purchasePreviewRequest)purchasePreviewRequest=rpc('crm_stock_read',{}).finally(()=>{purchasePreviewRequest=null;});
  const stock=await purchasePreviewRequest;
  if(!root.isConnected||!stock.admin)return;
  if(purchaseOverviewPending&&(stock.purchases||[]).some(p=>p.warehouse_id===purchaseOverviewPending.payload.warehouse_id&&p.material_id===purchaseOverviewPending.payload.material_id&&!p.received_at))purchaseOverviewPending=null;
  const matrix=stockIndex(stock);
  const items=matrix.entries.map(({m,byWarehouse})=>({m,needed:matrix.warehouses.filter(w=>byWarehouse.get(w.id)?.short).map(w=>({w,b:byWarehouse.get(w.id).b}))})).filter(row=>row.needed.length);
  onCount(items.length);
  content.removeAttribute('role');
  const pending=pendingPurchases(stock);
  if(orderedRoot?.isConnected){
   orderedRoot.hidden=!pending.length;
   orderedRoot.innerHTML='<div class="mw-heading"><h2>Заказанные товары · '+pending.length+'</h2><button type="button" class="btn btn-sm btn-ghost" data-open-orders>Открыть склад</button></div>'
    +(pending.length?'<ul class="wh-ordered-widget-list">'+pending.slice(0,5).map(({w,m,p})=>
      '<li><b>'+escape(m.name)+'</b><small>'+escape(w.name)+' · заказано '+date(p.ordered_at)+'</small></li>').join('')+'</ul>'
      +(pending.length>5?'<p class="mw-muted">И ещё '+(pending.length-5)+' позиций</p>':'')
      :'<p class="mw-muted">Сейчас нет товаров, ожидающих приёмки.</p>');
   orderedRoot.querySelector('[data-open-orders]').onclick=()=>openReceipts();
  }
  const toBuy=items.length?'<ul class="wh-purchase-preview">'+items.slice(0,6).map(({m,needed})=>
   `<li class="wh-overview-buy-row"><div><b>${escape(m.name)}</b><div class="wh-overview-buy-list">${needed.map(({w,b})=>`<div><small>${escape(w.name+' · '+balanceText(b,m.unit,stockScale(m,stock)))}</small><button type="button" class="btn btn-sm btn-secondary" data-action="overview-purchase" data-warehouse="${escape(w.id)}" data-material="${escape(m.id)}">Заказала</button></div>`).join('')}</div></div>${procurement(m,true)}</li>`).join('')+
   `</ul><button type="button" class="btn btn-sm btn-secondary" data-show-purchases>Все позиции к закупке · ${items.length}</button>`
   :'<p class="mw-muted">Сейчас нет позиций к закупке.</p>';
  content.innerHTML=toBuy+`<details class="wh-receipt-preview"><summary>Уже заказанные позиции <b>${pending.length}</b></summary>`+
   receiptRows(pending,'open-receipt')+'</details>';
  const all=content.querySelector('[data-show-purchases]');
  if(all)all.onclick=openPurchases;
  content.onclick=async e=>{
   const target=e.target.closest('[data-action="open-receipt"]');
   if(target)openReceipts(target.dataset.warehouse,target.dataset.material);
   const purchase=e.target.closest('[data-action="overview-purchase"]');
   if(!purchase)return;
   if(purchaseOverviewPending&&(purchaseOverviewPending.payload.warehouse_id!==purchase.dataset.warehouse||purchaseOverviewPending.payload.material_id!==purchase.dataset.material)){
    root.querySelector('[data-preview-message]').textContent='Сначала проверьте предыдущую отметку «Заказала».';return;
   }
   const payload={op:'purchase_ordered',warehouse_id:purchase.dataset.warehouse,material_id:purchase.dataset.material,ordered_at:null};
   if(!purchaseOverviewPending)purchaseOverviewPending={id:crypto.randomUUID(),payload};
   purchase.disabled=true;
   const message=root.querySelector('[data-preview-message]');
   message.textContent='Сохраняем отметку…';
   try{
    await sendWarehouseRequest(purchaseOverviewPending);
    purchaseOverviewPending=null;
    document.dispatchEvent(new Event('crm-stock-saved'));
    await mountPurchasePreview(root,onCount,orderedRoot);
    const saved=root.querySelector('[data-preview-message]');if(saved)saved.textContent='Заказано. Дата сохранена на складе.';
   }catch(error){
    if(error.confirmed)purchaseOverviewPending=null;
    purchase.disabled=false;
    message.textContent='Не удалось подтвердить отметку: '+error.message+' Нажмите «Заказала» ещё раз для проверки.';
   }
  };
 }catch(e){if(root.isConnected)content.textContent='Не удалось загрузить список к закупке.';if(orderedRoot?.isConnected)orderedRoot.textContent='Не удалось загрузить заказанные товары.';}
}
function catalog(){
 return `<div class="wh-catalog-tools">
  <div class="wh-catalog-actions"><button type="button" class="btn btn-primary" data-action="material">+ Добавить материал</button>
  <details class="wh-tools"><summary>Ещё действия</summary><div>${button('+ Категория','category')}${button('Назначить материалы','assign')}<label class="wh-check"><input id="wh-archive" type="checkbox" ${includeArchive?'checked':''}> Показать архив материалов</label></div></details></div>
  <div class="wh-catalog-filters"><input id="wh-search" type="search" aria-label="Поиск материала" placeholder="Название или артикул" value="${escape(search)}"><select aria-label="Категория материалов" id="wh-category">${option('','Все категории',category)}${orderedCategories().map(c=>option(c.id,c.name,category)).join('')}</select></div>
 </div><div id="wh-catalog-list">${catalogRows()}</div>`;
}
function orderedCategories(){
 const preferred=['Ткани одежда','Ткани','Букле','Наполнители','Фурнитура','Упаковка','Полиграфия','Прочее'];
 const rank=name=>{const n=preferred.indexOf(name);return n<0?preferred.length:n;};
 return [...data.categories].sort((a,b)=>rank(a.name)-rank(b.name)||a.name.localeCompare(b.name,'ru'));
}
function paletteNumber(material){
 for(const label of [material.sku,material.name]){
  const match=String(label||'').trim().match(/^(?:[НH№]\s*)(1[0-6]|[1-9])(?=$|[\s.·–—-])/iu);
  if(match)return Number(match[1]);
 }
 return Infinity;
}
function compareMaterials(a,b){
 const x=paletteNumber(a),y=paletteNumber(b);
 if(x!==y)return x<y?-1:1;
 return a.name.localeCompare(b.name,'ru',{numeric:true});
}
function purchaseLinks(description){
 const matches=String(description||'').match(/https?:\/\/[^\s<>"']+/gi)||[];
 return [...new Set(matches.map(match=>match.replace(/[.,;!?\])]+$/g,'')).filter(isPurchaseUrl))];
}
function isPurchaseUrl(value){
 try{const url=new URL(value);return /^https?:$/.test(url.protocol)&&!!url.hostname&&!url.username&&!url.password;}
 catch{return false;}
}
function procurement(m,compact=false){
 const links=purchaseLinks(m.description);
 return links.length?`<div class="wh-purchase">${links.map((href,i)=>{
  const host=new URL(href).hostname.replace(/^www\./,'');
  const name=host==='wildberries.ru'?'WB':host==='ozon.ru'?'Ozon':host;
  const duplicateStore=links.filter(l=>new URL(l).hostname.replace(/^www\./,'')===host).length>1;
  const above=String(m.description).split(href,1)[0].trimEnd().split('\n').at(-1)||'';
  const vendor=duplicateStore&&above.match(/^(Arben|Айхал)\b|^(Айхал)(?=\s|$)/iu)?.[0];
  const caption=vendor||name+(duplicateStore?' '+(i+1):'');
  return `<a class="wh-buy" href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="Закупить: ${escape(m.name)} · ${escape(caption)}">${links.length===1&&!compact?'Закупить · ':''}${escape(caption)} ↗</a>`;
 }).join('')}</div>`:'';
}
function catalogRows(){
 const query=search.trim().toLowerCase().replace(/^[hн№]\s*(?=\d)/u,'н');
 const list=data.materials.filter(m=>(m.active||includeArchive)&&(!category||m.category_id===category)&&`${m.name} ${m.sku}`.toLowerCase().includes(query));
 if(!list.length)return '<p class="wh-empty">По этому запросу материалов нет.</p>';
 return orderedCategories().map(c=>{
  const materials=list.filter(m=>m.category_id===c.id).sort(compareMaterials);
  return materials.length?`${groupStart(c,materials.length,'catalog',!!query||!!category)}<div class="wh-list">${materials.map(m=>`<article class="wh-material">
   ${photo(m)||'<span class="wh-photo wh-photo-empty" aria-hidden="true"></span>'}
   <div class="wh-material-main"><button type="button" class="wh-material-name" data-action="material" data-id="${m.id}">${escape(m.name)}</button><p>${[m.sku,m.unit,m.active?'':'Архив'].filter(Boolean).map(escape).join(' · ')}</p></div>
   <div class="wh-material-actions">${procurement(m)}${button('Остатки','material-balances',`data-id="${m.id}"`)}</div></article>`).join('')}</div></details>`:'';
 }).join('');
}
function photo(m){return m.photo?`<img class="wh-photo" data-photo="${escape(m.photo)}" alt="${escape(m.name)}" loading="lazy" decoding="async">`:'';}
async function hydratePhotos(){for(const img of host()?.querySelectorAll('[data-photo]')||[]){try{const r=await sbFetch(SB_URL+'/storage/v1/object/sign/crm-materials/'+img.dataset.photo,{method:'POST',headers:{...sbHeaders(),'Content-Type':'application/json'},body:JSON.stringify({expiresIn:300})});const d=await r.json();if(r.ok&&d.signedURL)img.src=SB_URL+'/storage/v1'+d.signedURL;}catch{img.alt='Фото временно недоступно';}}}
function purchaseFor(w,m){return data.purchases?.find(p=>p.warehouse_id===w.id&&p.material_id===m.id);}
function purchaseLabel(p){
 if(!p)return '';
 return `<span class="wh-purchase-date">${p.received_at?'Получено '+shortDate(p.received_at):'Заказано '+shortDate(p.ordered_at)}</span>`;
}
function master(asMaster=false){
 const w=warehouse(),admin=data.admin&&!asMaster;
 let h=admin?`<div class="wh-toolbar wh-master-tools"><select aria-label="Склад мастера" id="wh-person">${data.warehouses.map(x=>option(x.id,own(x),w?.id)).join('')}</select>${w?button('Как видит мастер','preview-master'):''}<details class="wh-tools"><summary>Настройки</summary><div>${button('Назначения и нормы','assign',`data-person="${w?.owner_id||''}"`)}${w?button('Периодичность','settings'):''}</div></details></div>`:'<h2 class="wh-section-title">Мой склад</h2>';
 h+='<details class="wh-guide"><summary>Как работать со складом</summary><ol>'
  +'<li>Откройте категорию и нажмите на остаток нужного материала.</li>'
  +'<li>Введите фактическое количество в указанной единице. Для тканей одежды, букле, плюша и полиграфии выберите оценку. Если материала нет, укажите 0 или выберите «Нет в наличии».</li>'
  +'<li>Если остаток не изменился, нажмите «Без изменений». Дата проверки обновится, прежнее количество сохранится. Если остаток изменился, выберите новое значение и нажмите «Сохранить».</li>'
  +'<li>Раз в две недели сверяйте все позиции. Когда придёт заказанный товар, откройте «Принять товар» и укажите, сколько пришло. Для незапланированных поступлений используйте «Поступление без заказа».</li></ol></details>';
 const stock=rows(w);
 if(!stock.length)return h+'<p class="wh-empty">Материалы появятся здесь после назначения.</p>';
 const ss=session(w),checked=new Set(data.lines.filter(l=>l.session_id===ss?.id).map(l=>l.material_id));
 if(data.stock_arrivals_supported&&(admin||stock.some(({m})=>!purchaseFor(w,m)||purchaseFor(w,m).received_at)))
  h+=`<div class="wh-toolbar wh-arrival-toolbar">${button('Поступление без заказа','stock-arrival',asMaster?'disabled':'')}</div>`;
 h+=`<div class="wh-count-summary"><b>${escape(own(w))}</b><span>${ss?`Сверено ${checked.size} из ${ss.required_ids.length}`:escape(summary(w))}</span></div>`;
 for(const [scale,title,ranges] of [['fabric','Как оценить остаток ткани',stockLevels],['print','Как оценить остаток полиграфии',printRanges]]){
  if(!stock.some(({m})=>stockScale(m)===scale))continue;
  h+=`<details class="wh-level-legend"><summary>${title}</summary>
   <dl>${Object.entries(stockLevels).map(([level,{label}])=>`<div><dt>${label}</dt><dd>${ranges[level].range}</dd></div>`).join('')}</dl>
  </details>`;
 }
 for(const c of orderedCategories()){
  const group=stock.filter(r=>r.m.category_id===c.id).sort((x,y)=>compareMaterials(x.m,y.m));
  if(!group.length)continue;
  h+=groupStart(c,group.length,w.id)+'<div class="wh-list">';
  for(const {a,m,b} of group){
   const scale=stockScale(m);
   const st=status(b,a,w.interval_days,m.unit,scale),d=asMaster?null:draft[m.id],included=!ss||ss.required_ids.includes(m.id);
   const short=needsPurchase(b,a,m.unit,scale),purchase=purchaseFor(w,m);
   const waiting=purchase&&!purchase.received_at;
   const expanded=editingStock===m.id&&!asMaster&&included;
   const stockLabel=b?balanceText(b,m.unit,scale):'Оценить';
   const attrs=`data-id="${m.id}"`;
   const control=scale
    ?levelSelect(`aria-label="Остаток: ${escape(m.name)}" data-stock-level="${m.id}"`,d?.stockLevel??(d?.quantity!=null?levelFromBalance({quantity:d.quantity},scale):levelFromBalance(b,scale)),scale,true)
    :`<label class="wh-quantity-field"><input aria-label="Фактический остаток: ${escape(m.name)}" data-quantity="${m.id}" inputmode="decimal" value="${escape(d?.quantity??b?.quantity??'')}" placeholder="—"><span>${escape(m.unit)}</span></label>`;
   const badges=[
    short&&!waiting?'<span class="wh-stock-status wh-status-low">К закупке</span>':'',
    st==='stale'?'<span class="wh-stock-status wh-status-stale">Пора проверить</span>':'',
 purchaseLabel(purchase),
    b?`<span>Сверено ${shortDate(b.checked_at)}</span>`:'',
    !included?'<span>В следующей проверке</span>':''
   ].join('');
   h+=`<article class="wh-stock wh-inline-stock ${short&&!waiting?'wh-low':''}">
    <div><b>${escape(m.name)}</b>${badges?`<div class="wh-stock-meta">${badges}</div>`:''}</div>
    <div class="wh-stock-actions">
      ${included?button(escape(stockLabel)+(asMaster?'':' ▾'),'edit-stock',attrs+` aria-label="Сверить остаток: ${escape(m.name)} — ${escape(stockLabel)}" aria-expanded="${expanded}" ${asMaster?'disabled':''}`):`<strong>${escape(stockLabel)}</strong>`}
      ${b&&included&&!asMaster&&!editingStock?button('Без изменений','unchanged-stock',attrs+` aria-label="Подтвердить без изменений: ${escape(m.name)}"`):''}
    </div>
    ${expanded?`<div class="wh-count-input">
      ${d?.baseline===null?'<span class="wh-stock-status wh-status-stale">Сверьте значение с новым остатком</span>':''}
      ${control}${button('Сохранить','save',attrs)}${button('Отмена','cancel-stock',attrs)}</div>`:''}
    ${admin?`<div class="wh-stock-purchase">${procurement(m,true)}
      ${Array.isArray(data.purchases)?button(waiting?'Принять':'Заказала',waiting?'receive-purchase':'purchase_ordered',attrs+` data-warehouse="${escape(w.id)}" data-material="${escape(m.id)}"`):''}
      ${button('Исправить','correct',attrs)}</div>`:''}
   </article>`;

  }
  h+='</div></details>';
 }
 return h;
}
function history(){const events=[...data.history,...older];return `<div class="wh-session-list">${data.sessions.map(s=>{const w=data.warehouses.find(w=>w.id===s.warehouse_id);return `<details class="card wh-box"><summary>${escape(w?own(w):'Мастер')} · ${s.completed_at?'Завершена':'Частичная проверка'}</summary><p>Начало: ${date(s.started_at)} · проверено ${s.checked_count??0} из ${s.required_ids.length}</p>${s.completed_at?`<p>Завершена: ${date(s.completed_at)}</p>`:''}</details>`;}).join('')}</div><p class="muted">История проверок, исправлений и настроек. По 100 записей на страницу.</p>${events.map(e=>{const m=data.materials.find(m=>m.id===e.material_id),w=data.warehouses.find(w=>w.id===e.warehouse_id);return `<article class="wh-history-row"><b>${escape(w?own(w):'Каталог')} · ${escape(m?.name||'Настройки')}</b><p>${date(e.happened_at)} · ${escape({inventory:'Инвентаризация',correct:'Исправление',material:'Материал',assignment:'Назначение',settings:'Периодичность',purchase_ordered:'Заказано',purchase_received:'Получено',purchase_accounted:'Уже учтено в остатке',stock_arrival:'Поступление'}[e.action]||e.action)}</p>${['inventory','correct'].includes(e.action)?`<p>${escape(balanceText(e.before_value,e.after_value?.unit,stockScale(m)))} → ${escape(balanceText(e.after_value,e.after_value?.unit,stockScale(m)))}</p>`:''}${['purchase_received','stock_arrival'].includes(e.action)&&e.after_value?.received_quantity!=null?`<p>Пришло ${escape(balanceText({quantity:e.after_value.received_quantity},e.after_value.unit))} · Остаток ${escape(balanceText(e.after_value,e.after_value.unit,stockScale(m)))}</p>`:''}${e.reason?`<p>Причина: ${escape(e.reason)}</p>`:''}${m&&e.action==='inventory'?procurement(m,true):''}</article>`;}).join('')}${events.length&&events.length%100===0?button('Ещё записи','history-more'):''}`;}
function dialog(title,body,onSubmit){const dlg=document.createElement('dialog');dlg.className='wh-dialog';dlg.innerHTML=`<form><h2>${escape(title)}</h2>${body}<p class="wh-form-error" role="alert"></p><div class="wh-toolbar"><button type="button" class="btn" data-close>Отмена</button><button class="btn btn-primary" type="submit">Сохранить</button></div></form>`;document.body.append(dlg);dlg.querySelector('[data-close]').onclick=()=>dlg.close();dlg.onclose=()=>dlg.remove();dlg.querySelector('form').onsubmit=async e=>{e.preventDefault();const btn=dlg.querySelector('[type=submit]');btn.disabled=true;try{await onSubmit(new FormData(e.target),dlg);dlg.close();}catch(err){dlg.querySelector('.wh-form-error').textContent=err.message;}finally{btn.disabled=false;}};dlg.showModal();return dlg;}
const materialPhotoFormats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
const materialPhotoTarget=250*1024;
async function compressMaterialPhoto(file){
  if(!Object.hasOwn(materialPhotoFormats,file.type)||file.size>25*1024*1024){
    throw Error('Выберите фото в формате JPEG, PNG или WebP до 25 МБ');
  }
  const image=new Image();
  const source=URL.createObjectURL(file);
  const canvas=document.createElement('canvas');
  try{
    image.src=source;
    try{await image.decode();}catch{throw Error('Не удалось открыть фото. Выберите другой файл');}
    const longest=Math.max(image.naturalWidth,image.naturalHeight);
    if(longest<=1000&&file.size<=materialPhotoTarget)return file;

    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Не удалось подготовить фото в этом браузере');
    for(const edge of [1000,800,640,480,360]){
      const scale=Math.min(1,edge/longest);
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const quality of [0.85,0.72,0.6]){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(!blob||blob.type!=='image/jpeg')throw Error('Не удалось сжать фото в этом браузере');
        if(blob.size<=materialPhotoTarget)return blob;
      }
    }
    throw Error('Не удалось уменьшить фото до 250 КБ. Выберите другой файл');
  }finally{
    URL.revokeObjectURL(source);
    canvas.width=canvas.height=0;
  }
}
function materialForm(id){const m=data.materials.find(m=>m.id===id)||{active:true,unit:'м'};dialog(id?'Изменить материал':'Новый материал',`<div class="wh-material-form"><label class="wh-wide">Название<input name="name" required maxlength="160" value="${escape(m.name||'')}"></label><label>Категория<select name="category_id">${data.categories.map(c=>option(c.id,c.name,m.category_id)).join('')}</select></label><label>Артикул<input name="sku" value="${escape(m.sku||'')}"></label><label>Единица<select name="unit">${units.map(u=>option(u,u,m.unit)).join('')}</select></label><label class="wh-wide">Описание и ссылки закупки<textarea placeholder="Вставьте ссылки на магазины, по одной на строку" name="description" maxlength="2000">${escape(m.description||'')}</textarea></label><label class="wh-wide">Фото (JPEG, PNG, WebP до 25 МБ)<input type="file" name="photo_file" accept="image/jpeg,image/png,image/webp"><small class="muted">CRM автоматически уменьшит фото перед загрузкой.</small></label><label class="wh-check wh-wide"><input name="active" type="checkbox" ${m.active?'checked':''}> Используется</label></div>`,async f=>{let photo=m.photo||'';const file=f.get('photo_file');if(file?.size){const image=await compressMaterialPhoto(file);photo=crypto.randomUUID()+'.'+materialPhotoFormats[image.type];const r=await sbFetch(SB_URL+'/storage/v1/object/crm-materials/'+photo,{method:'POST',headers:{...sbHeaders(),'Content-Type':image.type},body:image});if(!r.ok)throw Error('Фото не загрузилось');}await command({op:'material',id:m.id||null,version:m.version,name:f.get('name'),category_id:f.get('category_id'),sku:f.get('sku'),unit:f.get('unit'),description:f.get('description'),active:f.has('active'),photo});});}
function assignForm(person){
 const people=warehousePeople();
 const categories=orderedCategories();
 const materials=data.materials.filter(m=>m.active).sort(compareMaterials);
 const assignments=new Map();
 for(const w of data.warehouses){
  for(const assigned of data.assignments.filter(a=>a.warehouse_id===w.id)){
   assignments.set(w.owner_id+':'+assigned.material_id,assigned);
  }
 }
 const changes=new Map();
 const state={source:'',owner:people.some(p=>p.id===person)?person:'',query:'',category:'',assignedOnly:false};
 const values=(owner,id)=>{
  const key=owner+':'+id,previous=assignments.get(key);
  return changes.get(key)||{active:!!previous?.active,minimum:String(previous?.minimum??'')};
 };
 const edit=(id,patch)=>{
  const key=state.owner+':'+id;
  changes.set(key,{...values(state.owner,id),...patch,owner:state.owner,id});
 };
 const eligible=()=>materials.filter(m=>
  (!state.category||m.category_id===state.category)&&
  (!state.assignedOnly||values(state.owner,m.id).active)&&
  `${m.name} ${m.sku}`.toLowerCase().includes(state.query.trim().toLowerCase())
 );
 const countChanges=()=>[...changes.entries()].filter(([key,v])=>{
  const old=assignments.get(key);
  return v.active!==!!old?.active||v.minimum.trim()!==String(old?.minimum??'');
 });
 const body=`<div class="wh-assign-controls">
  <label>Мастер<select id="wh-assign-person" required autofocus>${option('','Выберите мастера',state.owner)}${people.map(p=>option(p.id,p.name,state.owner)).join('')}</select></label>
  <div class="wh-assign-filters" hidden>
   <div class="wh-copy-assign"><select aria-label="Как у другого мастера" data-copy-source></select><button type="button" class="btn" data-copy-assign title="Добавить материалы и перенести их минимальные нормы">Скопировать</button></div>
   <div class="wh-assign-filter-row"><input type="search" aria-label="Найти материал" placeholder="Поиск материала"><select aria-label="Категория назначения">${option('','Все категории','')}${categories.map(c=>option(c.id,c.name,'')).join('')}</select></div>
   <div class="wh-assign-options"><label><input type="checkbox" data-assigned-only> Только назначенные</label><button type="button" class="btn" data-assign-all title="Все активные материалы для выбранного мастера">Выбрать все</button><button type="button" class="btn" data-assign-visible hidden>Выбрать показанные</button></div>
  </div>
  <p class="wh-assign-count" aria-live="polite"></p>
 </div><div class="wh-assign-results"></div>`;
 const dlg=dialog('Назначить материалы',body,async(_form,panel)=>{
  const items=[];
  for(const [key,v] of countChanges()){
   const old=assignments.get(key),m=materials.find(x=>x.id===v.id);
   const minimum=v.minimum.trim()===''?null:number(v.minimum);
   if(minimum!==null&&['шт.','упаковка'].includes(m.unit)&&!Number.isInteger(minimum))throw Error('Укажите целый минимум для «'+m.name+'»');
   if(v.active!==!!old?.active||minimum!==(old?.minimum==null?null:Number(old.minimum))){
    items.push({owner_id:v.owner,material_id:v.id,version:old?.version||0,active:v.active,minimum});
   }
  }
  if(items.length){
   try{await command({op:'assign',items});}
   catch(error){if(pending)panel.close();throw error;}
  }
 });
 dlg.classList.add('wh-assign-dialog');
 const filters=dlg.querySelector('.wh-assign-filters');
 const list=dlg.querySelector('.wh-assign-results');
 const selectVisible=dlg.querySelector('[data-assign-visible]');
 const selectAll=dlg.querySelector('[data-assign-all]');
 const copySource=dlg.querySelector('[data-copy-source]');
 const copyButton=dlg.querySelector('[data-copy-assign]');
 const presets=people.filter(p=>materials.some(m=>assignments.get(p.id+':'+m.id)?.active));
 function showCopySources(){
  copySource.innerHTML=option('','Как у другого мастера',state.source)+presets.filter(p=>p.id!==state.owner).map(p=>option(p.id,p.name,state.source)).join('');
  copySource.disabled=!presets.some(p=>p.id!==state.owner);
  copyButton.disabled=!state.source;
 }
 const updateCount=()=>{
  const count=countChanges().length;
  dlg.querySelector('.wh-assign-count').textContent=count?'Изменений к сохранению: '+count:'';
  dlg.querySelector('[type=submit]').disabled=!count;
  selectAll.disabled=!state.owner||!materials.some(m=>!values(state.owner,m.id).active);
  selectVisible.hidden=state.assignedOnly||!(state.category||state.query.trim());
  selectVisible.disabled=state.assignedOnly||!eligible().some(m=>!values(state.owner,m.id).active);
 };
 const render=()=>{
  filters.hidden=!state.owner;
  if(!state.owner){
   list.innerHTML='<p class="muted">Выберите мастера, чтобы увидеть материалы.</p>';
   updateCount();return;
  }
  const shown=eligible();
  if(!shown.length){
   list.innerHTML='<p class="muted">Материалы не найдены.</p>';
   updateCount();return;
  }
  list.innerHTML=categories.map(category=>{
   const group=shown.filter(m=>m.category_id===category.id);
   if(!group.length)return '';
   return `<section class="wh-assign-group"><h3>${escape(category.name)}</h3>${group.map(m=>{
    const value=values(state.owner,m.id);
    return `<div class="wh-assign-item">
     <label class="wh-assign-material"><input type="checkbox" data-assign-id="${m.id}" ${value.active?'checked':''}><span><b>${escape(m.name)}</b><small>${[m.sku,m.unit].filter(Boolean).map(escape).join(' · ')}</small></span></label>
     <input data-min-id="${m.id}" aria-label="Минимум ${escape(m.name)}" inputmode="decimal" placeholder="Мин." value="${escape(value.minimum)}" ${value.active?'':'disabled'}>
    </div>`;
   }).join('')}</section>`;
  }).join('');
  updateCount();
 };
 dlg.querySelector('#wh-assign-person').onchange=e=>{state.owner=e.target.value;state.source='';showCopySources();render();};
 filters.querySelector('[type=search]').oninput=e=>{state.query=e.target.value;render();};
 filters.querySelector('[aria-label="Категория назначения"]').onchange=e=>{state.category=e.target.value;render();};
 filters.querySelector('[data-assigned-only]').onchange=e=>{state.assignedOnly=e.target.checked;render();};
 copySource.onchange=()=>{state.source=copySource.value;copyButton.disabled=!state.source;};
 copyButton.onclick=()=>{
  if(!state.owner||!state.source||state.owner===state.source)return;
  for(const m of materials){
   const source=assignments.get(state.source+':'+m.id);
   if(source?.active)edit(m.id,{active:true,minimum:String(source.minimum??'')});
  }
  render();
 };
 showCopySources();
 selectAll.onclick=()=>{materials.forEach(m=>edit(m.id,{active:true}));render();};
 selectVisible.onclick=()=>{eligible().forEach(m=>edit(m.id,{active:true}));render();};
 list.oninput=e=>{
  const {assignId,minId}=e.target.dataset;
  if(assignId){
   edit(assignId,{active:e.target.checked});
   e.target.closest('.wh-assign-item').querySelector('[data-min-id]').disabled=!e.target.checked;
  }
  if(minId)edit(minId,{minimum:e.target.value});
  updateCount();
 };
 render();
}
function setStockDraft(id,value,checked){
 const r=rows(warehouse()).find(r=>r.m.id===id);
 draft[id]={baseline:draft[id]?.baseline||lineVersions(r),checked,...(stockScale(r.m)?{stockLevel:value}:{quantity:value})};
}
function editStockField(field,id){setStockDraft(id,field.value,true);}
function input(e){
 const field=e.target;
 if(field.id==='wh-search'){search=field.value;el('catalog-list').innerHTML=catalogRows();hydratePhotos();}
 if(field.id==='wh-overview-search'){overviewSearch=field.value;el('overview-list').innerHTML=overviewRows();}
 if(field.dataset.quantity)editStockField(field,field.dataset.quantity);
}
function change(e){
 const field=e.target;
 if(field.id==='wh-overview-warehouse'){overviewWarehouse=field.value;paint();host().querySelector('#wh-overview-warehouse')?.focus();}
 if(field.id==='wh-purchases-only'){onlyPurchases=field.checked;el('overview-list').innerHTML=overviewRows();}
 if(field.id==='wh-archive'){includeArchive=field.checked;paint();}
 if(field.id==='wh-category'){category=field.value;paint();}
 if(field.id==='wh-person'){
  if(Object.values(draft).some(d=>d.checked)&&!confirm('Перейти к другому складу без сохранения введённых значений?')){field.value=selected;return;}
  selected=field.value;draft={};editingStock='';paint();
 }
 if(field.dataset.stockLevel)editStockField(field,field.dataset.stockLevel);

}
function arrivalLevels(balance,scale,received){
 if(scale==='plush')return balance?.stock_level==='high'?['high']:Object.keys(plushLevels);
 const bounds=scale==='print'?printBounds:fabricBounds;
 const [min,max]=bounds[balance?.stock_level]||[0,Infinity];
 const rounded=value=>Math.round(value*1000)/1000;
 return Object.entries(bounds).filter(([, [lower,upper]])=>
  lower<=rounded(max+received)&&upper>=rounded(min+received)).map(([level])=>level);
}
function arrivalDialog(w,onlyMaterialId=''){
 const stock=rows(w).filter(({m})=>onlyMaterialId?m.id===onlyMaterialId:data.admin||!purchaseFor(w,m)||!!purchaseFor(w,m).received_at)
  .sort((a,b)=>compareMaterials(a.m,b.m));
 if(!stock.length)throw Error('Материал больше не назначен. Обновите склад.');
 const entries=stock.map(({m,b})=>{
  const scale=stockScale(m),purchase=purchaseFor(w,m),waiting=purchase&&!purchase.received_at;
  const needsGrade=scale==='plush'||(scale&&b?.quantity==null);
  const title=escape(m.name),unit=escape(m.unit);
  return `<div class="wh-arrival-row" data-arrival-id="${escape(m.id)}">
   <label class="wh-check" ${onlyMaterialId?'hidden':''}><input type="checkbox" data-arrival-select ${onlyMaterialId?'checked':''}><span><b>${title}</b><small>Было: ${escape(balanceText(b,m.unit,scale))}${waiting?' · Заказано '+shortDate(purchase.ordered_at):''}</small></span></label>
   ${onlyMaterialId?`<div class="wh-arrival-single"><b>${title}</b><small>Заказано ${date(purchase?.ordered_at)} · Сейчас: ${escape(balanceText(b,m.unit,scale))}</small></div>`:''}
   <div class="wh-arrival-fields" ${onlyMaterialId?'':'hidden'}>
    <label>Пришло (${unit})<input data-arrival-qty inputmode="decimal" aria-label="Пришло: ${title}, ${unit}"></label>
    ${needsGrade?`<label data-arrival-grade-label>Итоговая оценка<select data-arrival-grade aria-label="Итоговая оценка: ${title}"></select></label>`
      :b?.quantity==null?`<label>Всего после поступления (${unit})<input data-arrival-total inputmode="decimal" aria-label="Всего после поступления: ${title}, ${unit}"></label>`:''}
    <small data-arrival-result aria-live="polite"></small>
    ${waiting?'<label class="wh-check wh-arrival-complete"><input type="checkbox" data-arrival-complete checked> Вся заказанная позиция получена</label>':''}
   </div>
  </div>`;
 }).join('');
 const dlg=dialog(onlyMaterialId?'Принять товар':'Поступление',`<input type="search" data-arrival-search aria-label="Найти материал" placeholder="Название или артикул" ${onlyMaterialId?'hidden':''}>
  <div class="wh-arrival-list">${entries}<p data-arrival-empty hidden>Материалы не найдены.</p></div>`,async (_,form)=>{
  if(pending?.payload.op==='stock_arrival'){await command(null,true);return;}
  const items=[];
  for(const [index,row] of controls.entries()){
   if(!row.querySelector('[data-arrival-select]').checked)continue;
   const entry=stock[index],{m}=entry;
   const quantity=materialQuantity(m,row.querySelector('[data-arrival-qty]').value);
   if(quantity<=0)throw Error('Введите количество, которое пришло: '+m.name);
   const item={...lineVersions(entry),received_quantity:quantity};
   const grade=row.querySelector('[data-arrival-grade]');
   if(grade){
    if(!grade.value)throw Error('Выберите итоговую оценку: '+m.name);
    item.stock_level=grade.value;
   }
   const total=row.querySelector('[data-arrival-total]');
   if(total){
    item.total_quantity=materialQuantity(m,total.value);
    if(item.total_quantity<quantity)throw Error('Итог не может быть меньше поступления: '+m.name);
   }
   if(row.querySelector('[data-arrival-complete]')?.checked)item.ordered_at=purchaseFor(w,m).ordered_at;
   items.push(item);
  }
  if(!items.length)throw Error('Выберите поступившие материалы');
  try{await command({op:'stock_arrival',warehouse_id:w.id,items});}
  catch(err){
   if(pending?.payload.op==='stock_arrival')form.querySelector('[type=submit]').textContent='Повторить сохранение';
   if(err.confirmed){
    form.close();
    await load(true);
    saveNotice={type:'error',title:'Поступление не сохранено',text:err.message,action:'stock-arrival',label:'Открыть поступление'};
    paint();
   }
   throw err;
  }
 });
 dlg.classList.add('wh-arrival-dialog');
 dlg.setAttribute('aria-label',onlyMaterialId?'Принять товар':'Поступление');
 if(onlyMaterialId)dlg.querySelector('[type=submit]').textContent='Принять товар';
 const controls=[...dlg.querySelectorAll('[data-arrival-id]')];
 const search=dlg.querySelector('[data-arrival-search]');
 search.oninput=()=>{
  const term=search.value.trim().toLowerCase();
  controls.forEach((row,index)=>{
   const {m}=stock[index];
   row.hidden=!row.querySelector('[data-arrival-select]').checked&&!(m.name+' '+m.sku).toLowerCase().includes(term);
  });
  dlg.querySelector('[data-arrival-empty]').hidden=controls.some(row=>!row.hidden);
 };
 for(const [index,row] of controls.entries()){
  const {m,b}=stock[index],scale=stockScale(m);
  const check=row.querySelector('[data-arrival-select]'),qty=row.querySelector('[data-arrival-qty]');
  const fields=row.querySelector('.wh-arrival-fields'),grade=row.querySelector('[data-arrival-grade]');
  const gradeLabel=row.querySelector('[data-arrival-grade-label]'),result=row.querySelector('[data-arrival-result]');
  const update=()=>{
   let received;
   try{received=materialQuantity(m,qty.value);}catch{}
   result.textContent='';
   if(grade){
    const levels=received>0?arrivalLevels(b,scale,received):[];
    const auto=levels.length===1;
    const value=auto?levels[0]:levels.includes(grade.value)?grade.value:'';
    grade.innerHTML=option('','Выберите оценку',value)+levels.map(level=>option(level,levelText(level,scale,true),value)).join('');
    gradeLabel.hidden=!levels.length||auto;
    if(auto)result.textContent='Станет: '+levelText(value,scale,true);
   }else if(received>0&&b?.quantity!=null){
    const total=Math.round((Number(b.quantity)+received)*1000)/1000;
    result.textContent='Станет: '+(scale?levelText(levelFromBalance({quantity:total},scale),scale,true)+' · ':'')+fmt(total)+' '+m.unit;
   }
  };
  check.onchange=()=>{fields.hidden=!check.checked;if(check.checked){update();qty.focus();}else search.oninput();};
  qty.oninput=update;
  if(onlyMaterialId){update();qty.focus();}
 }
}
function receiveDialog(row){
 const {w,m,p,b}=row;
 const unit=escape(m.unit);
 const requiresTotal=b?.quantity==null;
 const quantityField=(name,label)=>`<label>${label} (${unit})<input name="${name}" inputmode="decimal" required></label>`;
 dialog('Принять поставку',`<p><b>${escape(m.name)}</b><br>${escape(w.name)} · заказано ${date(p.ordered_at)}<br>Остаток: ${escape(balanceText(b,m.unit,stockScale(m)))}</p>`
  +quantityField('quantity','Пришло')
  +(requiresTotal?quantityField('total_quantity','Всего на складе после приёмки'):''),
 async (fields,dlg)=>{
  if(pending?.payload.op==='purchase_received'){
   await command(null,true);
   return;
  }
  const quantity=materialQuantity(m,fields.get('quantity'));
  if(quantity<=0)throw Error('Введите количество, которое пришло');
  const payload={...lineVersions(row),op:'purchase_received',warehouse_id:w.id,ordered_at:p.ordered_at,quantity};
  if(requiresTotal){
   payload.total_quantity=materialQuantity(m,fields.get('total_quantity'));
   if(payload.total_quantity<quantity)throw Error('Итоговый остаток должен быть не меньше поступившего количества');
  }
  try{await command(payload);}
  catch(err){
   if(pending?.payload.op==='purchase_received')dlg.querySelector('[type=submit]').textContent='Повторить сохранение';
   if(err.confirmed)await load();
   throw err;
  }
 });
}
function lineVersions(r){return {material_id:r.m.id,version:r.b?.version||0,assignment_version:r.a.version,material_version:r.m.version};}
function stockValue(m,value){
 const scale=stockScale(m);
 if(scale){
  if(!Object.hasOwn(scale==='plush'?plushLevels:stockLevels,value))throw Error('Выберите остаток для «'+m.name+'»');
  return value==='none'?{quantity:0}:{stock_level:value};
 }
 return {quantity:materialQuantity(m,value)};
}
function materialQuantity(m,value){
 const quantity=number(value);
 if(['шт.','упаковка'].includes(m.unit)&&!Number.isInteger(quantity))throw Error('Введите целое количество для «'+m.name+'»');
 return quantity;
}
async function sendWarehouseRequest(request){
 const reply=await rpc('crm_stock_command',{p_request:request.id,p_payload:request.payload});
 if(reply?.ok!==true)throw Error('Сервер не подтвердил сохранение');
 return reply;
}
function recoverInventoryDraft(request){
 const items=request?.queuedItems||(request?.payload.op==='inventory'?request.payload.items:null);
 if(!items)return;
 for(const item of items){
  const {material_id,quantity,stock_level,...versions}=item;
  const value=stock_level?{stockLevel:stock_level}:{quantity:String(quantity)};
  editingStock=material_id;
  if(!draft[material_id])draft[material_id]={...value,checked:true,baseline:{material_id,...versions}};
 }
}
async function command(payload,retry=false,queuedItems=null){
 if(busy||loading)throw Error('Дождитесь сохранения и обновления склада');
 if(isPreviewMode||previewMaster)throw Error('В режиме просмотра сохранение недоступно');
 if(pending&&!retry)throw Error('Сначала повторите неподтверждённый запрос');
 if(retry&&!pending)return;
 const key=ownerKey;
 const operation=(payload||pending?.payload)?.op;
 const receipt=operation==='purchase_received'||operation==='stock_arrival';
 const inventory=payload?.op==='inventory'||queuedItems||pending?.payload.op==='inventory'||pending?.queuedItems;
 if(inventory||receipt)saveNotice={type:'success',title:'Сохраняем остатки…'};
 busy=true;error='';paint();
 try{
  if(!retry){
   const request={id:crypto.randomUUID(),payload,...(queuedItems?{queuedItems}:{})};
   await pendingStore('put',request,key);
   if(key!==ownerKey)return;
   pending=request;
  }
  let request=pending;
  const reply=await sendWarehouseRequest(request);
  if(key!==ownerKey)return;
  if(request.queuedItems){
   if(typeof reply.id!=='string'||!reply.id)throw Error('Сервер не подтвердил начало проверки');
   const next={id:crypto.randomUUID(),payload:{op:'inventory',warehouse_id:request.payload.warehouse_id,session_id:reply.id,items:request.queuedItems}};
   // Persist the next request before sending it. A retry can only replay one saved step.
   await pendingStore('put',next,key);
   if(key!==ownerKey)return;
   pending=next;
   request=next;
   await sendWarehouseRequest(request);
   if(key!==ownerKey)return;
  }
  await pendingStore('delete',null,key);
  if(key!==ownerKey)return;
  pending=null;if(inventory){draft={};editingStock='';}error='Сохранено на сервере';
  document.dispatchEvent(new Event('crm-stock-saved'));
  if(receipt)saveNotice={type:'success',title:operation==='stock_arrival'?'Поступление сохранено':'Поставка принята',text:'Остатки и дата обновления сохранены.'};
  else if(inventory)saveNotice={type:'success',title:'Успешно сохранено',text:'Сервер подтвердил запись остатков.'};
  try{const next=await rpc('crm_stock_read',{});if(key!==ownerKey)return;data=next;}
  catch(e){
   if(key!==ownerKey)return;
   error='Сохранено на сервере, но не удалось обновить экран. Нажмите «Обновить данные».';
   if(inventory||receipt)saveNotice.text='Сервер подтвердил запись остатков. Обновите данные, чтобы увидеть новые значения.';
  }
 }catch(e){
  if(key!==ownerKey)return;
  if(e.confirmed&&pending){
   recoverInventoryDraft(pending);
   await pendingStore('delete',null,key);
   if(key!==ownerKey)return;
   pending=null;
  }
  error=e.message;
  if(receipt)saveNotice=null;
  if(inventory&&!pending)saveNotice={type:'error',title:'Остатки не сохранены',text:e.message,action:e.confirmed?'reconcile-stock':'save',label:e.confirmed?'Сверить остатки':'Повторить сохранение'};
  throw e;
 }finally{if(key===ownerKey){busy=false;paint();}}
}
async function click(e){const btn=e.target.closest('[data-action]');if(!btn||busy)return;const a=btn.dataset.action,w=data&&warehouse();try{
 if(previewMaster){if(a==='close-preview'){previewMaster=false;paint();}return;}
 if(a==='preview-master'&&data.admin&&w){previewMaster=true;paint();return;}
 if(a==='retry')await command(null,true);
 if(a==='reload'){if(Object.values(draft).some(d=>d.checked)&&!confirm('Обновить остатки с сервера? Введённые значения останутся, но при конфликте потребуется сверить их.'))return;await load();}
 if(a==='view'){view=btn.dataset.view;paint();}
 if(a==='select'){
  if(selected!==btn.dataset.id){
   if(Object.keys(draft).length&&!confirm('Перейти к другому складу без сохранения введённых значений?'))return;
   selected=btn.dataset.id;draft={};editingStock='';
  }
  view='masters';
  const material=btn.dataset.material;
  const entry=material&&data.materials.find(m=>m.id===material);
  if(entry)collapsedGroups.delete(selected+':'+entry.category_id);
  paint();
  if(entry){
   const target=host().querySelector(`[data-action="edit-stock"][data-id="${CSS.escape(material)}"],[data-action="correct"][data-id="${CSS.escape(material)}"]`);
   target?.scrollIntoView({block:'center'});
   target?.focus({preventScroll:true});
  }
 }
 if(a==='material')materialForm(btn.dataset.id);
 if(a==='assign')assignForm(btn.dataset.person);
 if(a==='category')dialog('Новая категория','<label>Название<input name="name" required maxlength="100"></label>',f=>command({op:'category',name:f.get('name')}));
 if(a==='settings')dialog('Периодичность проверки',`<label>Раз в сколько дней<input name="days" type="number" min="1" max="365" required value="${w.interval_days}"></label>`,f=>command({op:'settings',warehouse_id:w.id,version:w.version,interval_days:Number(f.get('days'))}));
 if(a==='dismiss-save'){saveNotice=null;paint();return;}
 if(a==='reconcile-stock'){await load(true);return;}
 if(a==='edit-stock'){
  if(editingStock&&editingStock!==btn.dataset.id&&draft[editingStock]&&!confirm('Открыть другой материал без сохранения остатка?'))return;
  const next=editingStock===btn.dataset.id?'':btn.dataset.id;
  if(editingStock)delete draft[editingStock];
  editingStock=next;paint();
  if(next)host().querySelector('[data-stock-level],[data-quantity]')?.focus({preventScroll:true});
  return;
 }
 if(a==='cancel-stock'){delete draft[btn.dataset.id];editingStock='';paint();return;}
 if(a==='unchanged-stock'){
  const r=rows(w).find(r=>r.m.id===btn.dataset.id);
  const s=session(w);
  if(!r?.b||(s&&!s.required_ids.includes(r.m.id)))throw Error('Остаток ещё не проверен или материал не входит в эту проверку');
  if(editingStock||Object.keys(draft).length)throw Error('Сначала сохраните или отмените открытое изменение остатка');
  const item={...lineVersions(r),...(r.b.stock_level?{stock_level:r.b.stock_level}:{quantity:r.b.quantity})};
  if(s)await command({op:'inventory',warehouse_id:w.id,session_id:s.id,items:[item]});
  else await command({op:'start',warehouse_id:w.id},false,[item]);
  return;
 }
 if(a==='stock-arrival'&&w&&data.stock_arrivals_supported){saveNotice=null;paint();arrivalDialog(w);return;}
 if(a==='receive-ordered'&&w&&data.stock_arrivals_supported){
  if(btn.dataset.warehouse!==w.id)throw Error('Этот товар относится к другому складу');
  const entry=pendingPurchases(data).find(({w,m})=>w.id===btn.dataset.warehouse&&m.id===btn.dataset.material);
  if(entry)arrivalDialog(w,entry.m.id);
  else throw Error('Товар уже принят или заказ изменился. Обновите склад.');
  return;
 }
 if(a==='receive-purchase'){
  const entry=pendingPurchases(data).find(({w,m})=>w.id===btn.dataset.warehouse&&m.id===btn.dataset.material);
  if(entry)receiveDialog(entry);
  return;
 }
 if(a==='purchase-accounted'){
  if(!data.admin||!data.purchase_accounted_supported)throw Error('Это действие пока недоступно');
  const entry=pendingPurchases(data).find(({w,m})=>w.id===btn.dataset.warehouse&&m.id===btn.dataset.material);
  if(!entry)throw Error('Поставка уже изменилась. Обновите склад.');
  const dlg=dialog('Уже учтено в остатке',`<p>${escape(entry.m.name)} · ${escape(own(entry.w))}</p><p>Поставка исчезнет из ожидающих приёмки у мастера. Количество и дата проверки остатка не изменятся.</p>`,
   ()=>command({op:'purchase_accounted',warehouse_id:entry.w.id,material_id:entry.m.id,ordered_at:entry.p.ordered_at}));
  dlg.querySelector('[type=submit]').textContent='Убрать из ожидающих';
  return;
 }
 if(a==='purchase_ordered'){
  const r=rows(w).find(r=>r.m.id===btn.dataset.id);
  const p=purchaseFor(w,r.m);
  await command({op:a,warehouse_id:w.id,material_id:r.m.id,ordered_at:p?.ordered_at??null});
  return;
 }
 if(a==='save'){
  const r=rows(w).find(r=>r.m.id===btn.dataset.id);
  const s=session(w);
  if(!r||(s&&!s.required_ids.includes(r.m.id)))throw Error('Материал не входит в эту проверку');
  const control=btn.closest('article').querySelector('[data-stock-level],[data-quantity]');
  const entry=draft[r.m.id];
  const items=[{...(entry?.baseline??lineVersions(r)),...stockValue(r.m,control.value)}];
  setStockDraft(r.m.id,control.value,true);
  if(s)await command({op:'inventory',warehouse_id:w.id,session_id:s.id,items});
  else await command({op:'start',warehouse_id:w.id},false,items);
 }
 if(a==='correct'){
  const r=rows(w).find(r=>r.m.id===btn.dataset.id);
  const scale=stockScale(r.m);
  const control=scale
   ?`<label>Остаток${levelSelect('name="value" required',levelFromBalance(r.b,scale),scale)}</label>`
   :`<label>Количество (${escape(r.m.unit)})<input name="value" inputmode="decimal" required value="${escape(r.b?.quantity??'')}"></label>`;
  dialog('Исправить остаток',control+'<label>Причина<textarea name="reason" required minlength="3" maxlength="1000"></textarea></label>',
   f=>command({op:'correct',warehouse_id:w.id,reason:f.get('reason'),items:[{...lineVersions(r),...stockValue(r.m,f.get('value'))}]}));
 }
 if(a==='material-balances'){const m=data.materials.find(m=>m.id===btn.dataset.id);const d=dialog(m.name,data.warehouses.map(w=>{const r=rows(w).find(r=>r.m.id===m.id);return r?`<p>${escape(own(w))}: ${escape(balanceText(r.b,m.unit,stockScale(m)))}</p>`:'';}).join(''),async()=>{});d.querySelector('[type=submit]').hidden=true;}
 if(a==='history-more'){const events=[...data.history,...older],next=await rpc('crm_stock_read',{p_before:events.at(-1).id});older.push(...next.history);paint();}
 }catch(err){
  error=err.message;
  if((a==='save'||a==='unchanged-stock')&&!saveNotice&&!pending)saveNotice={type:'error',title:'Остатки не сохранены',text:err.message};
  paint();
 }}
 global.CrmWarehouse={mount,mountPurchasePreview,number,status,escape};
 global.addEventListener?.('beforeunload',e=>{if(pending||Object.keys(draft).length){e.preventDefault();e.returnValue='';}});
})(globalThis);
