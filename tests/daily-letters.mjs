import fs from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const {personalGreeting}=await import('data:text/javascript;base64,'+fs.readFileSync('daily-letters.js').toString('base64'));
for(const [name,midnight] of [
 ['Даша','2026-12-03T14:00:00Z'],['Дарья','2026-12-03T14:00:00Z'],
 ['Света','2026-12-03T16:00:00Z'],['Светлана','2026-12-03T16:00:00Z'],
 ['Саша','2026-12-03T21:00:00Z'],['Вика','2026-12-03T21:00:00Z']
]){
 const before=personalGreeting(name,new Date(Date.parse(midnight)-1)),after=personalGreeting(name,new Date(midnight));
 assert.match(before.date,/3 декабря/);
 assert.equal(before.text,'Добрый вечер');
 assert.match(after.date,/4 декабря/);
 assert.equal(after.text,'Доброй ночи');
}
const instant=new Date('2026-12-04T02:00:00Z');
assert.equal(personalGreeting('Даша',instant).text,'Добрый день');
assert.equal(personalGreeting('Света',instant).text,'Доброе утро');
assert.equal(personalGreeting('Юлия',instant).text,'Доброй ночи');
const db=new PGlite();
const ids=Array.from({length:6},(_,i)=>'00000000-0000-4000-8000-00000000000'+(i+1));
const stamp=day=>'2026-12-'+String(day).padStart(2,'0')+'T09:00:00Z';
const sql=fs.readFileSync('supabase/migrations/021-daily-letters.sql','utf8').replaceAll("now() at time zone 'Europe/Moscow'","public.test_letter_now() at time zone 'Europe/Moscow'");
await db.exec(`create role anon;create role authenticated;create schema auth;create schema crm_private;
revoke all on schema crm_private from public,anon,authenticated;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.test_letter_now() returns timestamptz language sql as $$select current_setting('test.letter_clock')::timestamptz$$;
create table public.crm_profiles(user_id uuid primary key, role text, name text, active boolean);`);
for(const [i,role] of ['manager','director','master','master','director','master'].entries()){
 await db.query('insert into public.crm_profiles values ($1,$2,$3,$4)',[ids[i],role,'Fixture '+i,i!==5]);
}
await db.exec(sql);await db.exec(sql);
const pairRows=[1,2,3,4,5].map(i=>({id:'pair-'+i,founderMessage:'Founder '+i,cooMessage:'COO '+i,founderSignature:'Founder signature',enabled:true}));
const messages=['master','coo','founder'].flatMap(audience=>Array.from({length:12},(_,i)=>({id:audience+'-'+i,text:audience+' '+i,
 audience,weekend:i>=8,category:['humor','warm','care','personal'][i%4],kind:audience!=='master'&&i===3?'family':'ordinary',enabled:true})));
const initial={frequency:2,messages,pairs:pairRows};
await db.query('insert into crm_private.letter_recipient values ($1,$2),($3,$4)',[ids[0],'coo',ids[1],'founder']);
await db.query('insert into crm_private.letter_catalog(effective_from,body) values ($1,$2)',['2026-12-07',initial]);
async function as(i,at){
 await db.exec('reset role');
 await db.query("select set_config('test.letter_clock',$1,false),set_config('request.jwt.claim.sub',$2,false)",[typeof at==='number'?stamp(at):at,ids[i]||'']);
 await db.exec('set role authenticated');
}
const read=async()=> (await db.query('select public.crm_daily_letter() as message')).rows[0].message;
const admin=async(catalog=null,version=null)=> (await db.query('select public.crm_daily_letter_admin($1,$2) as data',[catalog,version])).rows[0].data;

try{
 const seenPairs=[],master=[],weekdayMaster=[];
 for(let day=7;day<=20;day++){
  const weekend=[0,5,6].includes(new Date(stamp(day)).getUTCDay());
  await as(1,day);const founder=await read();
  await as(0,day);const coo=await read();
  if(coo.kind==='pair'){
   assert.equal(weekend,false);
   assert.equal(founder.id,coo.id);
   assert.match(founder.text,/^Founder /);
   assert.match(coo.text,/^COO /);
   assert.equal(coo.signature,null);
   seenPairs.push({id:coo.id,day});
  }else{
   assert.equal(coo.audience,'coo');
   assert.equal(founder.audience,'founder');
  }
  await as(2,day);const own=await read();
  assert.equal(own.audience,'master');
  assert.equal(own.kind,'ordinary');
  assert.equal(own.weekend,weekend);
  if(!weekend)weekdayMaster.push(own.id);
  if(weekend)assert.ok(coo.weekend&&founder.weekend);
  assert.notEqual(own.id,master.at(-1));
  assert.deepEqual(await read(),own);
  master.push(own.id);
 }
 assert.equal(seenPairs.filter(p=>p.day<14).length,2);
 assert.equal(seenPairs.filter(p=>p.day>=14).length,2);
 assert.equal(new Set(seenPairs.map(p=>p.id)).size,4);
 assert.equal(new Set(weekdayMaster).size,8);
 await as(2,20);await assert.rejects(admin(),/Нет доступа/);
 await assert.rejects(db.exec("select crm_private.letter_for_day(null,'founder','2026-12-20')"),/permission denied/);
 await as(4,20);assert.equal(await read(),null);
 await as(5,20);await assert.rejects(read(),/Нет доступа/);
 await as(0,20);const original=await admin();
 const chosen=master.at(-1);
 const replaced={...initial,frequency:0,messages:messages.map(m=>m.id===chosen?{...m,enabled:false,text:'Changed'}:m)};
 const update=await admin(replaced,original.version);
 assert.equal(update.effective_from,'2026-12-21');
 await assert.rejects(admin(initial,original.version),/уже изменилась/);
 await assert.rejects(admin({...initial,messages:[{...messages[0],kind:'family'}]},update.version),/аудиторию/);
 await as(2,20);assert.equal((await read()).id,chosen);assert.notEqual((await read()).text,'Changed');
 await as(2,'2026-12-20T20:59:59Z');assert.equal((await read()).id,chosen);
 await as(2,'2026-12-20T21:00:00Z');assert.notEqual((await read()).id,chosen);
 for(let day=21;day<=27;day++){await as(0,day);assert.notEqual((await read()).kind,'pair');}
 await as(3,27);assert.equal((await read()).audience,'master');
 console.log('PASS Moscow midnight, stable assignments, pair cycles, private access, and next-day editable collections');
}finally{await db.close();}
