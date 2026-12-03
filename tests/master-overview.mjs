import fs from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const {overviewWeeks,summarizeMasterWeek}=await import('data:text/javascript;base64,'+fs.readFileSync('master-overview.js').toString('base64'));
const monday=overviewWeeks(Date.parse('2026-12-06T14:00:00Z'));
assert.equal(monday.key,'2026-12-14');
assert.equal(overviewWeeks(monday.start-1).key,'2026-12-07');
assert.equal(overviewWeeks(Date.parse('2026-12-04T13:59:59Z')).canSubmit,true);
assert.equal(overviewWeeks(Date.parse('2026-12-04T14:00:00Z')).canSubmit,false);
assert.equal(monday.canSubmit,true);
const order=(id,status,extra={})=>({id,status,master:'Света',qty:1,...extra});
const list=[order('a','work',{craftStage:'cut',qty:2}),order('b','ready'),order('c','sent',{sentAt:monday.start}),order('d','sent',{sentAt:monday.start-1}),order('e','nextweek',{qty:3}),order('f','work',{master:'Вика',qty:50}),order('g','planned',{sdekPreviousStatus:'work'}),
 order('h','archived',{prevStatus:'sent',readyAt:monday.start-1,sentAt:monday.start,qty:3}),
 order('i','ready',{readyAt:monday.start-2,qty:2}),
 order('j','planned',{readyAt:monday.start-3000,qty:4}),
 order('k','sent',{readyAt:monday.start,sentAt:monday.start,qty:2})];
const data=summarizeMasterWeek(list,'Света',monday.start,monday.next,[{key:'cut',label:'Раскроен'}],o=>o.qty,o=>['ready','sent','done'].includes(o.status)||o.status==='planned'&&o.sdekPreviousStatus!=='work');
assert.deepEqual([data.total,data.made,data.nextAssigned],[7,4,3]);
assert.equal(data.stages.reduce((n,s)=>n+s.count,0),7);
assert.equal(data.stages.find(s=>s.key==='cut').count,2);
assert.equal(data.stages.find(s=>s.key==='check').count,1);

const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;
 create schema auth;create schema crm_private;
 create function public.test_week_clock() returns timestamptz language sql as $$select current_setting('test.week_clock')::timestamptz$$;
 select set_config('test.week_clock','2026-12-04T13:59:59Z',false);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.crm_profiles(user_id uuid primary key,role text,name text,master_name text,active boolean);
 insert into public.crm_profiles values
 ('00000000-0000-4000-8000-000000000001','manager','Александра',null,true),
 ('00000000-0000-4000-8000-000000000002','master','Профиль Светы','Света',true),
 ('00000000-0000-4000-8000-000000000003','master','Вика','Вика',true),
 ('00000000-0000-4000-8000-000000000004','director','Даша','Даша',true);`);
 const useTestClock=sql=>sql.replaceAll("now() at time zone 'Asia/Vladivostok'","public.test_week_clock() at time zone 'Asia/Vladivostok'");
 for(const path of ['018-master-week-responses.sql','019-master-week-friday-deadline.sql']){
  const migration=useTestClock(fs.readFileSync('supabase/migrations/'+path,'utf8'));
  await db.exec(migration);await db.exec(migration);
 }
 const date='2026-12-07';
 async function user(n){
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",['00000000-0000-4000-8000-00000000000'+n]);
  await db.exec('set role authenticated');
 }
 const rpc=async(quantity=null,week=date)=>(await db.query('select public.crm_master_week_responses($1,$2) as rows',[week,quantity])).rows[0].rows;
 await user(2);
 assert.deepEqual(await rpc(),[]);
 await assert.rejects(rpc(31),/от 0 до 30/);
 await assert.rejects(rpc(4,'2026-01-05'),/новая неделя/);
 const [first]=await rpc(0);
 assert.equal(first.name,'Света');
 assert.equal(first.quantity,0);
 assert.ok(Date.parse(first.submitted_at));
 assert.deepEqual(await rpc(0),[first]);
 assert.equal((await rpc(6))[0].quantity,6);
 await assert.rejects(db.exec('select * from crm_private.master_week_responses'),/permission denied/);
 await user(3);
 assert.deepEqual(await rpc(),[]);
 await rpc(3);
 await user(4);
 await assert.rejects(rpc(),/Нет доступа/);
 await user(1);
 assert.deepEqual((await rpc()).map(r=>[r.name,r.quantity]).sort(),[['Вика',3],['Света',6]]);
 await assert.rejects(rpc(4),/Нет доступа/);
 await db.query("select set_config('test.week_clock','2026-12-04T14:00:00Z',false)");
 await user(2);
 assert.equal((await rpc())[0].quantity,6);
 await assert.rejects(rpc(5),/Приём ответов завершился/);
 assert.equal((await rpc())[0].quantity,6);
 await db.query("select set_config('test.week_clock','2026-12-06T14:00:00Z',false)");
 assert.equal((await rpc(2,'2026-12-14'))[0].quantity,2);
 console.log('PASS weekly boundaries, own orders, stage totals, server timestamp, role limits, retry and updated responses');
}finally{await db.close();}
