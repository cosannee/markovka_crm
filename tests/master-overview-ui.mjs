import fs from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try{
 const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 const types={'/':'text/html','/clothing-fabric.js':'text/javascript','/fonts/gogol-regular.woff2':'font/woff2','/master-overview.js':'text/javascript','/daily-letters.js':'text/javascript','/master-overview.css':'text/css','/warehouse/warehouse.js':'text/javascript','/warehouse/warehouse.css':'text/css'};
 await page.clock.setFixedTime(new Date('2026-12-04T13:59:59Z'));
 await page.route('http://127.0.0.1:4173/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(!types[path])return route.fulfill({status:404,body:''});
  return route.fulfill({contentType:types[path],body:fs.readFileSync(path==='/'?'index.html':'.'+path)});
 });
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
 await page.evaluate(()=>{
  role='master';realRole='master';masterName='Света';isPreviewMode=false;initialDataPending=false;initialDataError=false;
  crmProfile={id:'master-overview-test',role,name:'Света',masterName};crmSession={access_token:'test'};
  orders=[{id:'old',master:'Света',status:'archived',prevStatus:'sent',readyAt:Date.parse('2026-11-29T12:00:00Z'),sentAt:Date.parse('2026-11-30T12:00:00Z'),items:[{count:3}]},{id:'one',master:'Света',status:'work',craftStage:'cut',items:[{count:2}]},{id:'two',num:'СВ-102',master:'Света',status:'ready',closed:true,items:[{count:1,toyType:'Мишка'}]},{id:'other',master:'Вика',status:'work',items:[{count:99}]}];tasks=[{id:'mine',from:'Александра',to:'Света',text:'Проверить работу',done:false},{id:'other',to:'Вика',text:'Чужая задача',done:false}];finance=[];
  saveTasks=async()=>true;
  window.mockResponses=[];window.rejectSubmit=true;
  sbFetch=async(url,opts)=>{
   if(url.includes('crm_daily_letter_admin')){
    const p=JSON.parse(opts.body);
    if(p.p_catalog)window.mockLetterCatalog=p.p_catalog;
    return new Response(JSON.stringify({version:'test',catalog:window.mockLetterCatalog||{frequency:2,messages:[],pairs:[]}}),{status:200});
   }
   if(url.endsWith('/crm_daily_letter'))return new Response(JSON.stringify(window.mockDailyLetter||{text:'Послание для проверки',author:'Другой автор'}),{status:200});
   if(url.includes('crm_stock_read')&&window.clothingStockFixture)return new Response(JSON.stringify(window.clothingStockFixture),{status:200});
   if(url.includes('crm_stock_read'))return new Response(JSON.stringify({admin:role==='manager',purchases:[{warehouse_id:'w1',material_id:'m2',ordered_at:'2026-12-03T11:00:00Z',received_at:null}],people:[{id:'master-overview-test',name:'Света'}],
    warehouses:[{id:'w1',owner_id:'master-overview-test',interval_days:14}],balances:[{warehouse_id:'w1',material_id:'m1',quantity:1,checked_at:'2026-12-03T10:00:00Z'},{warehouse_id:'w1',material_id:'m2',quantity:12,checked_at:'2026-12-03T10:00:00Z'}],
    materials:[{id:'m1',name:'Нитки',unit:'шт.',active:true,category_id:'c1'},{id:'m2',name:'Подкладка',unit:'м',active:true,category_id:'c1'}],
    assignments:[{warehouse_id:'w1',material_id:'m1',active:true,minimum:2},{warehouse_id:'w1',material_id:'m2',active:true,minimum:2}],categories:[{id:'c1',name:'Ткани'}],sessions:[],lines:[],history:[]}),{status:200});
   const p=JSON.parse(opts.body);
   if(p.p_quantity!==undefined){
    if(window.rejectSubmit)return new Response(JSON.stringify({message:'Нет связи'}),{status:503});
    window.mockResponses=[{name:'Света',quantity:p.p_quantity,week_start:p.p_week,submitted_at:new Date().toISOString()}];
   }
   return new Response(JSON.stringify(window.mockResponses),{status:200});
  };
  document.getElementById('login').style.display='none';document.getElementById('app').style.display='flex';
  renderTab('overview');
 });
 await page.getByText('Послание от Марковки',{exact:true}).waitFor();
 await page.getByText('Другой автор',{exact:true}).waitFor();
 assert.equal(await page.locator('.daily-pair-mark').count(),0);
 assert.equal(await page.locator('#page-title').isVisible(),false);
 const monogram=page.locator('#tabs-bar .overview-monogram');
 assert.equal(await monogram.textContent(),'М');
 const overviewTab=page.locator('#tabs-bar').getByRole('button',{name:'Обзор',exact:true});
 await overviewTab.waitFor();
 assert.equal(await overviewTab.locator('.tab-label').isVisible(),false);
 assert.equal(await overviewTab.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 assert.equal(await monogram.evaluate(el=>getComputedStyle(el).color),'rgb(157, 61, 49)');
 const centered=await monogram.evaluate(el=>{
  const mark=el.getBoundingClientRect(),tab=el.closest('button').getBoundingClientRect();
  return Math.abs(mark.x+mark.width/2-tab.x-tab.width/2)<1 && Math.abs(mark.y+mark.height/2-tab.y-tab.height/2)<1;
 });
 assert.equal(centered,true);
 assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(251, 248, 241)');
 assert.equal(await page.locator('.mw-operations').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
 await page.setViewportSize({width:1024,height:812});
 assert.equal(await overviewTab.locator('.tab-label').isVisible(),true);
 await page.setViewportSize({width:375,height:812});
 assert.deepEqual(await page.evaluate(async()=>(await document.fonts.load('27px Gogol','М')).map(f=>f.status)),['loaded']);
 assert.equal(await page.locator('.daily-greeting h2').evaluate(el=>getComputedStyle(el).fontStyle),'italic');
 const weekPlan=page.locator('.mw-week-plan');
 assert.equal(await weekPlan.getAttribute('open'),'');
 const openWeek=weekPlan.getByRole('button',{name:'Открыть мою неделю'});
 await openWeek.waitFor();
 assert.equal(await weekPlan.locator('.mw-stages dd').allTextContents().then(x=>x.join(',')),'2,1');
 await weekPlan.locator('summary').click();
 await openWeek.waitFor({state:'hidden'});
 await weekPlan.locator('summary').click();
 await openWeek.waitFor();
 await page.getByText(/Последнее внесение · 3 дек./).waitFor();
 assert.deepEqual(await page.locator('.mw-shipping-count').allTextContents(),['1','0','0']);
 await page.evaluate(()=>{
  orders.push(
   {id:'wait',num:'СВ-103',master:'Света',status:'ready',closed:false,hasWaybill:true,items:[{count:1,toyType:'Зайка'}]},
   {id:'other-wait',num:'ВК-104',master:'Вика',status:'ready',closed:false,items:[{count:1,toyType:'Зайка'}]}
  );
  renderTab('overview');
 });
 const awaiting=page.locator('.mw-shipping-waiting');
 await awaiting.getByText('Пока не упаковывать',{exact:true}).waitFor();
 assert.deepEqual(await page.locator('.mw-shipping-count').allTextContents(),['1','0','1']);
 await awaiting.locator('summary').click();
 assert.equal(await awaiting.getByRole('button',{name:/ВК-104/}).count(),0);
 await awaiting.getByRole('button',{name:'СВ-103 Зайка'}).click();
 await page.locator('#c-wait').waitFor();
 await page.evaluate(()=>{
  orders=orders.filter(o=>!['wait','other-wait'].includes(o.id));
  renderTab('overview');
 });
 const packing=page.locator('.mw-shipping details').filter({hasText:'К упаковке'});
 const packingOrder=packing.getByRole('button',{name:'СВ-102 Мишка'});
 assert.equal(await packingOrder.isVisible(),false);
 await packing.locator('summary').click();
 await packingOrder.click();
 await page.locator('#c-two').waitFor();
 await page.locator('#tabs-bar').getByRole('button',{name:'Обзор'}).click();
 assert.equal(await page.getByText('Чужая задача').count(),0);
 await page.getByRole('checkbox',{name:'Выполнить задачу: Проверить работу'}).click();
 await page.getByText('Открытых задач нет.').waitFor();
 await page.getByRole('button',{name:/Склад Последнее внесение/}).click();
 await page.getByText('Как работать со складом',{exact:true}).waitFor();
 assert.equal(await page.locator('#tabs-bar .tab.active:visible').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 await page.getByText('Как работать со складом',{exact:true}).click();
 await page.getByText(/Раз в две недели сверяйте/).waitFor();
 await page.locator('#tabs-bar').getByRole('button',{name:'Обзор'}).click();
 assert.equal(await page.locator('#main > :first-child').getAttribute('id'),'daily-greeting-root');
 await page.getByRole('heading',{name:'Добрый вечер, Света!'}).waitFor();
 assert.match(await page.locator('.daily-greeting time').textContent(),/пятница, 4 декабря 2026/);
 await page.getByText(/Ответ до пятницы.*23:59 по Владивостоку/).waitFor();
 assert.equal(await page.locator('.mw-progress strong').textContent(),'1 из 3');
 assert.deepEqual(await page.locator('#tabs-bar .tab:visible > span:last-child').allTextContents(),['Обзор','Заказы','Неделя','Ещё']);
 const quantity=page.getByRole('spinbutton',{name:'Сколько игрушек готовы взять?'});
 await quantity.fill('0');
 await page.getByRole('button',{name:'Отправить Александре'}).click();
 await page.getByText('Ответ не отправлен. Нет связи').waitFor();
 assert.equal(await quantity.inputValue(),'0');
 await page.evaluate(()=>window.rejectSubmit=false);
 await page.getByRole('button',{name:'Отправить Александре'}).click();
 await page.getByText(/Отправлено: 0 шт./).waitFor();
 await page.clock.setFixedTime(new Date('2026-12-04T14:00:00Z'));
 await page.evaluate(()=>renderTab('overview'));
 await page.getByText('Приём ответов завершён.').waitFor();
 await page.getByText(/Отправлено: 0 шт./).waitFor();
 assert.equal(await quantity.count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const sewing=await page.evaluate(()=>{
  role=realRole='manager';masterName='Александра';crmProfile={...crmProfile,role};
  const items=[{weightG:660,count:1}];
  const current={id:'sewing-current',master:masterName,status:'work',items};
  const next={id:'sewing-next',master:masterName,status:'nextweek',items:[{...items[0],count:2}]};
  const paid={id:'sewing-paid',master:masterName,status:'ready',items,postpayPaid:true};
  orders=[current,next,paid,{id:'another-master',master:'Света',status:'work',items}];
  renderTab('overview');
  return {current:fmt(calcMasterPay(current)+calcMasterPay(paid)),due:fmt(remainingPay(current)),next:fmt(calcMasterPay(next))};
 });
 const sewingPlan=page.getByRole('region',{name:'Швейный план Саши'});
 assert.deepEqual(await sewingPlan.locator('strong').allTextContents(),[sewing.current,sewing.due]);
 const managerNav=page.getByRole('navigation',{name:'План и склад'});
 await page.getByRole('heading',{name:'Текущая неделя',exact:true}).first().waitFor();
 assert.equal(await page.locator('#next-week-panel').count(),0);
 await managerNav.getByRole('button',{name:'Следующая неделя'}).click();
 await page.getByRole('heading',{name:'Ответы мастеров на следующую неделю'}).waitFor();
 assert.deepEqual(await sewingPlan.locator('strong').allTextContents(),[sewing.next]);
 await page.locator('.mw-manager li').filter({hasText:'Света'}).getByText('0 шт.').waitFor();
 assert.ok((await page.locator('.mw-manager time').textContent()).match(/\d{2}:\d{2}/));
 await managerNav.getByRole('button',{name:/Склад/}).click();
 const purchasePreview=page.getByRole('region',{name:'Склад: закупки и поставки'});
 await purchasePreview.getByText('Нитки',{exact:true}).waitFor();
 assert.equal(await purchasePreview.getByText('Подкладка',{exact:true}).isVisible(),false);
 await purchasePreview.getByRole('button',{name:'Все позиции к закупке · 1'}).click();
 const warehouse=page.locator('#warehouse-root');
 await warehouse.getByRole('table').waitFor();
 assert.equal(await warehouse.getByRole('checkbox',{name:/К закупке/}).isChecked(),true);
 assert.equal(await warehouse.getByRole('rowheader',{name:'Подкладка'}).count(),0);
 await warehouse.getByRole('checkbox',{name:/К закупке/}).uncheck();
 await warehouse.getByRole('rowheader',{name:'Подкладка'}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>renderTab('overview'));
 const alreadyOrdered=purchasePreview.locator('details').filter({hasText:'Уже заказанные позиции'});
 await alreadyOrdered.locator('summary').click();
 await alreadyOrdered.getByText(/Света · Заказано/).waitFor();
 await alreadyOrdered.getByRole('button',{name:'Принять: Подкладка, Света'}).click();
 const arrival=page.getByRole('dialog').filter({hasText:'Принять поставку'});
 await arrival.getByLabel('Пришло (м)',{exact:true}).waitFor();
 await arrival.getByRole('button',{name:'Отмена',exact:true}).click();
 await page.evaluate(()=>renderTab('daily-letters'));
 await page.getByRole('button',{name:'Добавить послание'}).click();
 const editor=page.getByRole('dialog');
 await editor.getByLabel('Аудитория').selectOption('coo');
 await editor.getByLabel('Тип',{exact:true}).selectOption('family');
 await editor.getByLabel('Послание',{exact:true}).fill('Тестовое послание Александре');
 await editor.getByLabel('Подпись',{exact:true}).fill('Тестовая подпись');
 await editor.getByText('Предпросмотр',{exact:true}).click();
 await editor.getByText('Тестовая подпись',{exact:true}).waitFor();
 await editor.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.locator('.daily-items').getByText('Тестовое послание Александре').waitFor();
 await page.getByRole('button',{name:'Пары',exact:true}).click();
 await page.getByRole('spinbutton',{name:'Синхронных дней в неделю'}).fill('3');
 await page.getByRole('button',{name:'Сохранить частоту'}).click();
 await page.getByText('Частота сохранена.').waitFor();
 await page.evaluate(()=>{
  window.mockLetterCatalog.messages.push(
   {audience:'master',kind:'ordinary',weekend:true,enabled:true,text:'Выходное послание из мастерской подборки'},
   {audience:'master',kind:'ordinary',weekend:false,enabled:true,text:'Буднее послание из мастерской подборки'}
  );
  switchPreview('master','Света','Мастер','Света');
 });
 await page.getByText('Пример из подборки для мастеров').waitFor();
 await page.getByText('Выходное послание из мастерской подборки').waitFor();
 assert.equal(await page.getByText('Буднее послание из мастерской подборки').count(),0);
 assert.equal(await page.getByText('Тестовое послание Александре').count(),0);
 await page.evaluate(()=>{
  isPreviewMode=false;role=realRole='director';masterName=null;crmProfile={...crmProfile,role,name:'Даша'};
  orders=[{id:'pack',master:'Даша',status:'ready',closed:true,items:[{count:5}]},
    {id:'ship',num:'Д-202',master:'Даша',status:'ready',closed:true,hasWaybill:true,items:[{count:1,toyType:'Зайка'}]},
    {id:'else',master:'Света',status:'ready',closed:true,items:[{count:9}]}];
  window.mockResponses=[];renderTab('overview');
 });
 await page.getByRole('heading',{name:'Доброй ночи, Даша!'}).waitFor();
 assert.match(await page.locator('.daily-greeting time').textContent(),/суббота, 5 декабря 2026/);
 assert.deepEqual(await page.locator('#tabs-bar .tab:visible > span:last-child').allTextContents(),['Обзор','Заказы','Неделя','Ещё']);
 assert.deepEqual(await page.locator('.mw-shipping-count').allTextContents(),['1','1','0']);
 const shipping=page.locator('.mw-shipping details').filter({hasText:'К отправке'});
 await shipping.locator('summary').click();
 await shipping.getByRole('button',{name:'Д-202 Зайка'}).waitFor();
 assert.equal(await shipping.getByText('СВ-102').count(),0);
 assert.equal(await page.locator('.mw-progress strong').textContent(),'6 из 6');
 assert.equal(await weekPlan.getAttribute('open'),null);
 assert.equal(await page.locator('[data-stock-date], [data-week-response]').count(),0);
 assert.equal(await page.getByRole('heading',{name:'Следующая неделя',exact:true}).count(),0);
 assert.equal(await page.getByRole('heading',{name:'Ответы мастеров на следующую неделю'}).count(),0);
 assert.equal(await page.getByRole('spinbutton',{name:'Сколько игрушек готовы взять?'}).count(),0);
 const weekMoney=await page.evaluate(()=>{
  const make=(id,master,status,price,details={})=>({id,master,status,items:[{price,weightG:660,count:1}],...details});
  const dash=make('dash','Даша','work',10000);
  const closed=make('paid','Света','done',8000,{closed:true,closedAt:Date.parse('2026-12-01T10:00:00Z'),dividendPaid:true,financePayments:{dividend:{amount:450}}});
  const previous=make('past','Света','ready',88000,{closed:true,closedAt:Date.parse('2026-11-28T10:00:00Z')});
  const next=make('next','Света','nextweek',99000);
  orders=[dash,closed,previous,next];
  tasks=[
   {id:'linked',kind:'extra_work',to:'Света',orderId:'paid',amount:200},
   {id:'standalone',kind:'extra_work',to:'Света',created:Date.parse('2026-12-02T10:00:00Z'),amount:100},
   {id:'future',kind:'extra_work',to:'Света',orderId:'next',amount:5000}
  ];
  return {
   mine:fmt(calcMasterPay(dash)+calcDividend(dash)+450),
   cutter:fmt(calcMasterPay(closed)+300),
   net:fmt(calcCosts(dash).profit+calcCosts(closed).profit-calcDividend(dash)-450-300)
  };
 });
 await page.getByRole('button',{name:'Финансы недели',exact:true}).click();
 const money=page.getByRole('region',{name:'Финансы недели'});
 assert.deepEqual(await money.locator('.week-money-summary dd').allTextContents(),['18 000 ₽',weekMoney.net]);
 await money.locator('.week-money-panel').filter({hasText:'Мой заработок'}).getByText(weekMoney.mine,{exact:true}).waitFor();
 await money.locator('.week-money-row').filter({hasText:'Света'}).getByText(weekMoney.cutter,{exact:true}).waitFor();
 assert.equal(await money.locator('details').getAttribute('open'),null);
 await money.getByText('Что вычли из выручки').click();
 await money.getByText('Налог 5%',{exact:true}).waitFor();
 const priorPays=await page.evaluate(()=>{
  const order=(id,master,other)=>({id,num:id,master,status:'ready',items:[{price:10000,weightG:660,count:1}],...other});
  const old=order('old-payout','Даша',{postpayPaid:true,financePayments:{postpay:{txId:'old-tx',at:Date.parse('2026-12-01T10:00:00Z')}}});
  const fresh=order('fresh-payout','Даша',{postpayPaid:true,financePayments:{postpay:{txId:'fresh-tx',at:Date.parse('2026-11-28T10:00:00Z')}}});
  const legacy=order('old-legacy','Вика',{postpayPaid:true});
  const advance=order('advance-order','Света',{advancePaid:true,advancePayment:{txId:'adv-tx',amount:400}});
  const missing=order('unknown-date','Юлия',{postpayPaid:true});
  const voided=order('void-order','Цветочек',{postpayPaid:true});
  const tx=(id,date,other)=>({id,kind:'tx',type:'expense',date,...other});
  const records=[
   tx('old-tx','2026-11-29'),
   tx('fresh-tx','2026-11-30'),
   tx('old-unallocated','2026-11-29',{source:'payout',category:'ЗП Вика',comment:'Готовые заказы · old-legacy'}),
   tx('adv-tx','2026-11-29'),
   tx('void-tx','2026-11-28',{voided:true,payoutLines:[{orderId:'void-order',type:'postpay'}]}),
   tx('xw-tx','2026-11-29')
  ];
  const list=[old,fresh,legacy,advance,missing,voided];
  const extras=[{id:'extra',to:'Даша',orderId:old.id,amount:150,done:true,payoutTxId:'xw-tx',paidAt:Date.parse('2026-12-01T10:00:00Z')}];
  const baseline=directorWeekMoney(list,extras,getAnalyticsWeekRange(0),[]);
  const actual=directorWeekMoney(list,extras,getAnalyticsWeekRange(0),records);
  return {
   actual,baseline,oldWage:calcMasterPay(old)+calcMasterPay(legacy),
   freshWage:calcMasterPay(fresh), partialWage:calcMasterPay(advance)-400
  };
 });
 assert.equal(priorPays.actual.revenue,60000);
 assert.equal(priorPays.actual.net,priorPays.baseline.net);
 assert.equal(priorPays.actual.dividend,priorPays.baseline.dividend);
 assert.equal(priorPays.actual.mine,priorPays.freshWage);
 assert.equal(priorPays.actual.paidBefore,priorPays.oldWage+400+150);
 assert.equal(priorPays.actual.undatedPay,2);
 assert.equal(Object.fromEntries(priorPays.actual.people)['Вика'],undefined);
 assert.equal(Object.fromEntries(priorPays.actual.people)['Света'],priorPays.partialWage);
 await page.setViewportSize({width:320,height:812});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>{role=realRole='manager';renderTab('stats');});
 assert.equal(await page.locator('.week-money').count(),0);
 await page.getByText('Результат за период',{exact:true}).waitFor();
 for(const [roleName,ownLine,otherLine,signature] of [
  ['manager','Реплика Александры','Реплика Дарьи','Ярик'],
  ['director','Реплика Дарьи','Реплика Александры','Марк']
 ]){
  await page.evaluate(({roleName,ownLine})=>{
   role=realRole=roleName;
   crmProfile={...crmProfile,id:roleName+'-pair',role};
   window.mockDailyLetter={kind:'pair',text:ownLine,signature:'С любовью, Марковка',author:'Автор пары'};
   renderTab('overview');
  },{roleName,ownLine});
  const letter=page.locator('#daily-greeting-root .daily-letter');
  await letter.getByText(ownLine,{exact:true}).waitFor();
  assert.deepEqual(await letter.locator(':scope > *').evaluateAll(nodes=>nodes.map(el=>el.tagName)),['SMALL','P']);
  assert.equal(await letter.locator('.daily-pair-stars').textContent(),'✧✧');
  await letter.getByText('У этого есть вторая сторона',{exact:true}).waitFor();
  await letter.getByText('У второй участницы сегодня связанное послание.',{exact:true}).waitFor();
  assert.equal(await page.getByText(otherLine,{exact:true}).count(),0);
  await page.evaluate(signature=>{
   crmProfile={...crmProfile,id:crmProfile.id+'-family'};
   window.mockDailyLetter={kind:'family',text:'Личное послание',signature};
   renderTab('overview');
  },signature);
  await letter.getByText(signature,{exact:true}).waitFor();
  assert.equal(await letter.locator('.daily-pair-mark').count(),0);
  await letter.getByText('Послание от Марковки',{exact:true}).waitFor();
 }
 await page.evaluate(()=>{
  role=realRole='manager';orders=[];fSort='date';showArchive=true;
  renderTab('list');
 });
 const back=page.locator('.archive-back');
 assert.equal(await back.textContent(),'Вернуться к заказам');
 await back.click();
 const sort=page.getByRole('button',{name:'Сортировка: Сначала новые',exact:true});
 assert.equal(await sort.textContent(),'Сначала новые');
 await sort.click();
 await page.locator('#drop-sort').getByText('Сначала старые',{exact:true}).click();
 await page.getByRole('button',{name:'Сортировка: Сначала старые',exact:true}).waitFor();
 assert.equal(await page.locator('.logout-btn').textContent(),'Выйти');
 assert.equal(await page.locator('#to-top').textContent(),'Наверх');
 await page.evaluate(()=>{
  orders=[
   {id:'plan-one',num:'ПЛ-101',master:'Света',status:'nextweek',items:[{count:3},{count:1}]},
   {id:'plan-two',num:'ПЛ-102',master:'Юлия',status:'nextweek',items:[{count:2}]},
   {id:'active-one',num:'РБ-103',master:'Света',status:'work',items:[{count:1}]}
  ];
  tasks=[{id:'plan',kind:'capacity_plan',weekStart:capacityWeek().key,capacities:{'Света':6,'Юлия':2,'Вика':0}}];
  saveOrders=async()=>true;
  fStatus='all';showArchive=false;search='';
  renderTab('list');
 });
 const total=page.locator('#list-count-lbl');
 assert.equal(await total.textContent(),'Заказов: 3 · Игрушек: 7');
 await page.locator('#search-field').fill('ПЛ-10');
 await page.getByText('Заказов: 2 · Игрушек: 6',{exact:true}).waitFor();
 const assign=page.locator('#c-plan-one .order-quick-edit select');
 assert.equal(await assign.locator('option[value="Света"]').textContent(),'Света · 4 из 6 шт.');
 assert.equal(await assign.locator('option[value="Вика"]').textContent(),'Вика · 0 из 0 шт.');
 assert.equal(await assign.locator('option[value="Виктория"]').textContent(),'Виктория · 0 шт. · план не задан');
 await assign.selectOption('Юлия');
 assert.equal(await assign.locator('option[value="Юлия"]').textContent(),'Юлия · 6 из 2 шт.');
 assert.equal(await assign.locator('option[value="Света"]').textContent(),'Света · 0 из 6 шт.');
 await page.evaluate(()=>openEdit('active-one'));
 await page.locator('#est').selectOption('nextweek');
 assert.equal(await page.locator('#emas option[value="Юлия"]').textContent(),'Юлия · 6 из 2 шт.');
 assert.equal(await page.locator('#emas').inputValue(),'Света');
 await page.evaluate(()=>{closeModal();renderTab('add');});
 await page.locator('#fst').selectOption('nextweek');
 assert.equal(await page.locator('#fmas option[value="Юлия"]').textContent(),'Юлия · 6 из 2 шт.');
 await page.evaluate(()=>{
  role=realRole='master';masterName='Света';fStatus='all';showArchive=false;
  renderTab('master');
 });
 assert.equal(await page.locator('.orders-total').textContent(),'Заказов: 1 · Игрушек: 1');
 await page.evaluate(()=>{
  role=realRole='manager';crmProfile={...crmProfile,id:'clothing-manager',role};fStatus='all';showArchive=false;search='';
  window.clothingStockFixture={
   categories:[{id:'clothes',name:'Ткани одежда'}],people:[{id:'p',name:'Света'}],warehouses:[{id:'w',owner_id:'p'}],
   materials:[{id:'m7',category_id:'clothes',sku:'Н7',name:'Жёлтый муслин',active:true},{id:'m5',category_id:'clothes',sku:'Н5-ХЛОПОК',name:'Н5 · Хлопок',unit:'м',active:true}],
   assignments:[{warehouse_id:'w',material_id:'m7',active:true},{warehouse_id:'w',material_id:'m5',active:true}],
   balances:[{warehouse_id:'w',material_id:'m7',stock_level:'very_low'},{warehouse_id:'w',material_id:'m5',quantity:0}]
  };
  orders=[{id:'fabric-1',num:'Т-001',master:'Света',status:'work',items:[{toyType:'Мишка',count:1,clothes:'Комбинезон №7 / Воротничок №5'}]}];
  renderTab('list');
 });
 const fabricOrder=page.locator('#c-fabric-1');
 await fabricOrder.locator('.clothing-stock-dot[data-tone=yellow][aria-label="Очень мало"]').waitFor();
 await fabricOrder.locator('.clothing-stock-dot[data-tone=red][aria-label="Нет в наличии"]').waitFor();
 assert.deepEqual(await fabricOrder.locator('.order-fabric-code').allTextContents(),['Н7','Н5']);
 assert.deepEqual(await fabricOrder.locator('.order-fabric-stock').allTextContents(),['Очень мало','0 м']);
 await page.evaluate(()=>{
  window.clothingStockFixture.balances=[{warehouse_id:'w',material_id:'m7',stock_level:'normal'}];
  document.dispatchEvent(new Event('crm-stock-saved'));
 });
 await fabricOrder.locator('.clothing-stock-dot[data-tone=green]').waitFor();
 assert.deepEqual(await fabricOrder.locator('.order-fabric-stock').allTextContents(),['Нормально','Не проверен']);
 assert.equal(await fabricOrder.locator('[aria-label="Остаток не проверен"]').getAttribute('data-tone'),'');

 for(const width of [375,1280]){
  await page.setViewportSize({width,height:812});
  const styles=await fabricOrder.locator('.order-quick-edit').evaluate(root=>
   [...root.querySelectorAll('select,button')].map(control=>{
    const css=getComputedStyle(control),rect=control.getBoundingClientRect();
    return [rect.y,rect.height,css.fontSize,css.fontWeight,css.backgroundColor,css.borderRadius];
   })
  );
  assert.deepEqual(styles[0],styles[1]);
 }
 await page.setViewportSize({width:375,height:812});
 await fabricOrder.getByRole('button',{name:/Изменить статус заказа/}).click();
 await page.locator('#quick-status-modal').getByRole('button',{name:'Закрыть',exact:true}).click();
 await fabricOrder.getByRole('button',{name:'Изменить одежду'}).click();
 const clothing=page.locator('#quick-clothes-modal');
 assert.equal(await clothing.getByLabel('Комбинезон',{exact:false}).inputValue(),'Н7');
 await clothing.locator('[data-fabric-picker="collar"]').selectOption('Н7');
 await clothing.getByLabel('Примечание к одежде').fill('Без сборки');
 await clothing.getByRole('button',{name:'Сохранить',exact:true}).click();
 await fabricOrder.getByText('Без сборки',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>orders[0].items[0].clothes),'Комбинезон Н7 / Воротничок Н7\nПримечание: Без сборки');
 await page.evaluate(()=>openEdit('fabric-1'));
 const editClothes=page.locator('#edit-items-container');
 await page.locator('#emas').selectOption('Даша');
 assert.equal(await editClothes.locator('[data-fabric-picker]').count(),0);
 assert.equal(await editClothes.getByLabel('Одежда',{exact:true}).inputValue(),'Комбинезон Н7 / Воротничок Н7\nПримечание: Без сборки');
 await page.locator('#emas').selectOption('Света');
 assert.equal(await editClothes.locator('[data-fabric-picker="collar"]').inputValue(),'Н7');
 assert.equal(await editClothes.getByLabel('Примечание к одежде').inputValue(),'Без сборки');
 await page.evaluate(()=>{closeModal();renderTab('add');});
 const addClothes=page.locator('#items-container');
 await addClothes.getByLabel('Одежда',{exact:true}).fill('Платье по фото');
 await page.locator('#fmas').selectOption('Света');
 assert.equal(await addClothes.getByLabel('Примечание к одежде').inputValue(),'Платье по фото');
 await page.locator('#fmas').selectOption('Даша');
 assert.equal(await addClothes.getByLabel('Одежда',{exact:true}).inputValue(),'Платье по фото');
 await page.evaluate(()=>{
  orders[0].master='Даша';
  renderTab('list');
 });
 assert.equal(await fabricOrder.locator('[data-clothing-stock]').count(),0);
 await fabricOrder.getByRole('button',{name:'Изменить одежду'}).click();
 const plainClothing=clothing.getByLabel('Одежда',{exact:true});
 await plainClothing.fill('Комбинезон №7');
 await clothing.getByRole('button',{name:'Сохранить',exact:true}).click();
 await fabricOrder.locator('.order-clothes-value').filter({hasText:'Комбинезон №7'}).waitFor();
 assert.equal(await page.evaluate(()=>orders[0].items[0].clothes),'Комбинезон №7');
 await page.evaluate(()=>{
  role=realRole='director';masterName='Даша';crmProfile={...crmProfile,id:'director-clothing',role,name:'Даша',masterName};
  orders[0].master='Света';
  renderTab('warehouse');
 });
 assert.deepEqual(await page.evaluate(()=>[tab,appNavItems().some(item=>item.id==='warehouse')]),['overview',false]);
 await page.evaluate(()=>openEdit('fabric-1'));
 assert.equal(await editClothes.getByLabel('Одежда',{exact:true}).inputValue(),'Комбинезон №7');
 assert.equal(await page.locator('[data-clothing-stock]').count(),0);
 const parseClothes=await page.evaluate(()=>[
  ClothingFabric.read('4-комбинезончик и 11-воротничок'),
  ClothingFabric.read('Комбинезон Н6, воротничок 11 и 16 вместе'),
  ClothingFabric.read('Воротник — жёлтый муслин в мушку'),
  ClothingFabric.read('Н10')
 ]);
 assert.deepEqual(parseClothes.map(({coverall,collar})=>[coverall,collar]),[['Н4','Н11'],['Н6',''],['','Н7'],['','']]);
 await page.evaluate(()=>{
  closeModal();
  role=realRole='manager';masterName='Александра';crmProfile={...crmProfile,role};
  orders=[
   {id:'reh-1',num:'Р-301',master:'Света',status:'ready',created:Date.now(),prepaid:500,items:[{toyType:'Мишка',count:1,price:2000,heightCm:32,weightG:660}]},
   {id:'reh-paid',num:'Р-302',master:'Света',status:'ready',created:Date.now(),prepaid:2000,items:[{toyType:'Зайка',count:1,price:2000}]}
  ];
  tasks=[];saveOrders=async()=>true;saveTasks=async()=>true;fStatus='all';showArchive=false;search='';
  renderTab('list');
 });
 assert.equal(await page.locator('#c-reh-paid').getByRole('button',{name:'Найти новых родителей'}).count(),0);
 await page.locator('#c-reh-1 [data-toggle-id="reh-1"]').first().click();
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#c-reh-1').getByRole('button',{name:'Найти новых родителей'}).click();
 const rehome=page.getByRole('region',{name:'Поиск новых родителей'});
 const linked=rehome.locator('.rehome-card').filter({hasText:'Р-301'});
 await linked.getByText('Р-301 · Мишка',{exact:true}).waitFor();
 assert.match(await linked.textContent(),/32 см · 660 г/);
 assert.deepEqual(await page.evaluate(()=>[orders[0].status,orders[0].prevStatus,orders[0].prepaid,payoutReadyStatus(orders[0]),dashboardData(orders).active.map(o=>o.id)]),['archived','ready',500,true,['reh-paid']]);
 await rehome.getByText('Добавить малыша по росту и весу',{exact:true}).click();
 await rehome.getByLabel('Рост, см').fill('37.5');
 await rehome.getByLabel('Вес, г').fill('800');
 await rehome.getByLabel('Комментарий').fill('Мишка бежевый');
 await rehome.getByRole('button',{name:'Добавить малыша',exact:true}).click();
 await rehome.getByText(/37,5 см · 800 г/).waitFor();
 assert.equal(await page.evaluate(()=>orders.length),2,'standalone entries stay out of orders');
 await page.evaluate(()=>{role=realRole='director';masterName='Даша';crmProfile={...crmProfile,role};renderTab('more');});
 await page.getByRole('button',{name:/Найти новых родителей/}).click();
 await rehome.getByText('Мишка бежевый',{exact:true}).waitFor();
 const baby=rehome.locator('.rehome-card').filter({hasText:'Мишка бежевый'});
 await baby.getByRole('button',{name:'Родители найдены',exact:true}).click();
 await rehome.getByText('Родители найдены · 1',{exact:true}).click();
 await baby.getByText('Снова ищем',{exact:true}).waitFor();
 await linked.getByRole('button',{name:'Открыть заказ',exact:true}).click();
 await page.locator('#c-reh-1').getByRole('button',{name:/Ищем новых родителей/}).waitFor();
 await page.evaluate(()=>openEdit('reh-1'));
 assert.equal(await page.locator('#est').inputValue(),'archived');
 await page.evaluate(()=>{closeModal();renderTab('rehome');});
 await linked.getByRole('button',{name:'Вернуть в план',exact:true}).click();
 await linked.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>[orders[0].status,orders[0].rehome,orders[0].prepaid]),['ready',undefined,500]);
 await rehome.getByText('Перенести заказ из плана',{exact:true}).click();
 await rehome.getByLabel('Заказ',{exact:true}).selectOption('reh-1');
 page.once('dialog',dialog=>dialog.accept());
 await rehome.getByRole('button',{name:'Перенести',exact:true}).click();
 await linked.waitFor();
 assert.equal(await page.evaluate(()=>orders[0].rehome.by),'Даша');

 await page.evaluate(()=>{role=realRole='master';masterName='Света';crmProfile={...crmProfile,role};renderTab('rehome');});
 assert.equal(await rehome.count(),0);
 assert.equal(await page.evaluate(()=>appNavItems().some(item=>item.id==='rehome')),false);
 console.log('PASS clothing fields, warehouse colours, plain navigation and weekly overview');
}finally{await browser.close();}
