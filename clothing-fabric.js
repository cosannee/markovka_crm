(function(global){
'use strict';
const codes=Array.from({length:16},(_,i)=>'Н'+(i+1));
const garment='комб(?:инезон(?:чик)?[а-я]?|ез(?:ик)?[а-я]?)?|ромпер|ворот(?:ничок|ничек|ника?|ника?м)?';
const qualifier='(?:новый(?:\\s+вид)?\\s+|в\\s+)?';
const fabric='(?:(?:номер|[нhn№#])\\s*[-–]?\\s*)?(1[0-6]|[1-9])(?![\\p{L}\\p{N}]|[.,]\\d)';
const leading=new RegExp('(?<![\\p{L}\\p{N}])('+garment+')\\s*[:=–—-]?\\s*'+qualifier+fabric,'giu');
const trailing=new RegExp('(?<![\\p{L}\\p{N}])'+fabric+'(?:\\s*[-–—]\\s*|\\s+)('+garment+')(?!\\p{L})','giu');
const nextCode=new RegExp('^\\s*(?:и|\\+|/)\\s*'+fabric,'iu');
const nextGarment=new RegExp('^(?:\\s*[-–—]\\s*|\\s+)(?:'+garment+')(?!\\p{L})','iu');
const paletteNames=new Map([
 ['тёмный пудрово-розовый жатый муслин','Н1'],['бежевый муслин с сердечками','Н2'],['фисташковый муслин в полоску','Н3'],
 ['фисташковый муслин в мушку','Н4'],['варёный хлопок мильфлёр','Н5'],['розовый муслин в белую точку','Н6'],
 ['жёлтый муслин в мушку','Н7'],['белый муслин с красными сердечками','Н8'],['голубой воздушный муслин','Н9'],
 ['голубовато-серый в точку','Н10'],['белый воздушный муслин','Н11'],['муслин молочный','Н12'],
 ['хлопок в клетку','Н13'],['бежевый варёный хлопок','Н14'],['шоколадный муслин','Н15'],['мягкий фатин с блёстками','Н16']
].map(([name,code])=>[name.replaceAll('ё','е'),code]));
const byName=new RegExp('(?<![\\p{L}\\p{N}])('+garment+')\\s*[:=–—-]?\\s*\\(?('
 +Array.from(paletteNames.keys()).join('|')+')(?!\\p{L})\\)?','giu');
const canonical=/^(?:Комбинезон (Н\d+|—)) \/ (?:Воротничок (Н\d+|—))(?:\nПримечание: ([\s\S]*))?$/u;
const stockLabels={
 none:{label:'Нет в наличии',tone:'red'},very_low:{label:'Очень мало',tone:'yellow'},low:{label:'Мало',tone:'yellow'},
 normal:{label:'Нормально',tone:'green'},high:{label:'Много',tone:'green'}
};
function read(value){
 const raw=String(value??'').trim();
 const saved=raw.match(canonical);
 if(saved)return {coverall:codes.includes(saved[1])?saved[1]:'',collar:codes.includes(saved[2])?saved[2]:'',note:saved[3]||'',review:false};
 const result={coverall:'',collar:'',note:raw,review:false};
 const ambiguous=new Set();
 const matches=[];
 function record(match,word,code){
  const start=match.index,end=start+match[0].length;
  if(matches.some(m=>m.start<end&&start<m.end))return;
  matches.push({start,end});
  const key=word.toLowerCase().startsWith('ворот')?'collar':'coverall';
  const rest=raw.slice(end);
  const extra=rest.match(nextCode);
  if((result[key]&&result[key]!==code)||(extra&&!nextGarment.test(rest.slice(extra[0].length))))ambiguous.add(key);
  result[key]=code;
 }
 for(const match of raw.matchAll(leading))record(match,match[1],'Н'+match[2]);
 for(const match of raw.matchAll(trailing))record(match,match[2],'Н'+match[1]);
 for(const match of raw.replace(/[ёЁ]/g,c=>c==='ё'?'е':'Е').matchAll(byName))record(match,match[1],paletteNames.get(match[2].toLowerCase()));
 for(const key of ambiguous)result[key]='';
 // String.split uses the same offsets as regex matches, including for surrogate pairs.
 const unmatched=raw.split('');
 for(const {start,end} of matches)unmatched.fill(' ',start,end);
 if(matches.length&&!ambiguous.size&&!unmatched.join('').replace(/[\s,.;:/+&–—-]/gu,'').replace(/(?<!\p{L})и(?!\p{L})/gu,'').trim())result.note='';
 result.review=!!result.note;
 return result;
}
function write(coverall,collar,note){
 note=String(note??'').trim();
 if(!coverall&&!collar&&!note)return '';
 return 'Комбинезон '+(codes.includes(coverall)?coverall:'—')+' / Воротничок '+(codes.includes(collar)?collar:'—')+(note?'\nПримечание: '+note:'');
}
function index(stock){
 const categories=new Set(stock.categories.filter(c=>/^ткани (для )?одежд[аы]$/iu.test(c.name.trim())).map(c=>c.id));
 const materials=new Map();
 for(const material of stock.materials){
  if(!material.active||!categories.has(material.category_id))continue;
  const match=String(material.sku||'').trim().match(/^[нhn№]?\s*(1[0-6]|[1-9])$/iu)||material.name.match(/^[нh](1[0-6]|[1-9])(?!\d)/iu);
  if(match){const code='Н'+match[1];materials.set(code,materials.has(code)?null:material);}
 }
 const owners=new Map(stock.people.map(p=>[p.id,p.name]));
 const warehouses=new Map(stock.warehouses.filter(w=>owners.has(w.owner_id)).map(w=>[owners.get(w.owner_id),w.id]));
 const assignments=new Set(stock.assignments.filter(a=>a.active).map(a=>a.warehouse_id+':'+a.material_id));
 const balances=new Map(stock.balances.map(b=>[b.warehouse_id+':'+b.material_id,b]));
 return function lookup(code,master){
  const material=materials.get(code);
  const warehouse=warehouses.get(master);
  if(!warehouse)return {name:material?.name,label:master?'Нет данных по складу':'Мастер не назначен'};
  if(!material)return {label:'Ткань не найдена на складе'};
  const key=warehouse+':'+material.id;
  if(!assignments.has(key))return {name:material.name,label:'Не назначена мастеру'};
  const balance=balances.get(key);
  if(!balance)return {name:material.name,label:'Остаток не проверен'};
  const qty=balance.quantity==null?null:Number(balance.quantity);
  const level=balance.stock_level||(qty===null?'':qty===0?'none':qty<0.5?'very_low':qty<1?'low':qty<=2?'normal':'high');
  return {name:material.name,quantity:balance.stock_level?null:qty,unit:material.unit,...(stockLabels[level]||{label:'Остаток не проверен'})};
 };
}
global.ClothingFabric={codes,read,write,index};
})(globalThis);
