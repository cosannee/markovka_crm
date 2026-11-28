import fs from 'node:fs';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const context=await browser.newContext({viewport:{width:430,height:932},deviceScaleFactor:1,isMobile:true,hasTouch:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const root=new URL('../',import.meta.url);const source=fs.readFileSync(new URL('index.html',root),'utf8');
const css=[...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
let admin=true,fail='',conflict=false,calls=[];
const d={admin:true,people:[{id:'p1',name:'Вика'},{id:'p2',name:'Даша'}],categories:[{id:'c1',name:'Ткани'}],materials:[{id:'m1',name:'Тёмно-пудровый муслин',category_id:'c1',sku:'Н1',unit:'м',active:true,version:1},{id:'m2',name:'Пуговицы',category_id:'c1',sku:'П2',unit:'шт.',active:true,version:1}],warehouses:[{id:'w1',owner_id:'p1',interval_days:14,version:1}],assignments:[{warehouse_id:'w1',material_id:'m1',active:true,minimum:2,version:1},{warehouse_id:'w1',material_id:'m2',active:true,minimum:null,version:1}],balances:[{warehouse_id:'w1',material_id:'m1',quantity:0,version:1,checked_at:new Date().toISOString()}],sessions:[],lines:[],history:[]};
await page.route('http://localhost:8324/**',async route=>{const path=new URL(route.request().url()).pathname;if(path.endsWith('crm_stock_read'))return route.fulfill({json:{...d,admin}});if(path.endsWith('crm_stock_command')){const body=route.request().postDataJSON();calls.push(body);if(conflict&&body.p_payload.op==='inventory')return route.fulfill({status:409,json:{message:'Остаток изменился на другом устройстве. Обновите данные'}});if(fail===body.p_payload.op)return route.abort();if(body.p_payload.op==='start'&&!d.sessions.length)d.sessions.push({id:'s1',warehouse_id:'w1',required_ids:['m1','m2'],completed_at:null});return route.fulfill({json:{ok:true,id:body.p_payload.op==='start'?'s1':'w1'}});}if(path.endsWith('.js'))return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(new URL('warehouse/warehouse.js',root),'utf8')});if(path.endsWith('.css'))return route.fulfill({contentType:'text/css',body:fs.readFileSync(new URL('warehouse/warehouse.css',root),'utf8')});return route.fulfill({contentType:'text/html',body:`<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><link rel="stylesheet" href="/warehouse.css"></head><body style="padding:16px"><main id="warehouse-root"></main><script>const crmProfile={id:'test-account'},isPreviewMode=false,SB_URL='http://localhost:8324';function sbFetch(...a){return fetch(...a)}function sbHeaders(){return {}}</script><script src="/warehouse.js"></script><script>CrmWarehouse.mount()</script></body></html>`});});
let uploadedPhoto;
await page.route('**/storage/v1/object/crm-materials/*',async route=>{
  const request=route.request();
  uploadedPhoto={body:request.postDataBuffer(),type:request.headers()['content-type'],name:new URL(request.url()).pathname.split('/').pop()};
  await route.fulfill({json:{ok:true}});
});
await page.goto('http://localhost:8324/');
for(const viewport of [{width:1470,height:800},{width:430,height:932},{width:390,height:600}]){
 await page.setViewportSize(viewport);
 await page.getByRole('button',{name:'Назначить материалы',exact:true}).last().click();
 const dialog=page.locator('dialog.wh-dialog');await dialog.waitFor();
 const box=await dialog.boundingBox();
 assert.ok(box.x>=8&&box.y>=8&&box.x+box.width<=viewport.width-8&&box.y+box.height<=viewport.height-8,'dialog fits viewport '+JSON.stringify({viewport,box}));
 assert.ok(Math.abs(box.x+box.width/2-viewport.width/2)<2,'dialog is horizontally centered');
 assert.ok(Math.abs(box.y+box.height/2-viewport.height/2)<2,'dialog is vertically centered');
 assert.equal(await dialog.evaluate(d=>d.matches(':modal')),true,'dialog above sidebar');
 await page.screenshot({path:'/private/tmp/markovka-stock-test/warehouse-dialog-'+viewport.width+'.png'});
 await dialog.locator('[data-close]').click();await dialog.waitFor({state:'detached'});
}
await page.setViewportSize({width:430,height:932});
await page.getByRole('button',{name:'Назначить материалы',exact:true}).last().click();
const assignments=page.locator('.wh-assign-dialog');
await assignments.locator('#wh-assign-person').selectOption('p2');
await assignments.getByRole('searchbox',{name:'Найти материал'}).fill('Пуговицы');
assert.equal(await assignments.locator('.wh-assign-item').count(),1);
await assignments.locator('[data-assign-id=m2]').check();
await assignments.locator('[data-min-id=m2]').fill('3');
await assignments.locator('#wh-assign-person').selectOption('p1');
await assignments.getByRole('searchbox',{name:'Найти материал'}).fill('муслин');
await assignments.locator('[data-min-id=m1]').fill('4');
await assignments.locator('#wh-assign-person').selectOption('p2');
await assignments.getByRole('searchbox',{name:'Найти материал'}).clear();
await assignments.locator('[data-assigned-only]').check();
assert.equal(await assignments.locator('.wh-assign-item').count(),1);
assert.equal(await assignments.locator('[data-min-id=m2]').inputValue(),'3');
await assignments.locator('button[type=submit]').click();
await assignments.waitFor({state:'detached'});
assert.deepEqual(calls.at(-1).p_payload,{op:'assign',items:[
 {owner_id:'p2',material_id:'m2',version:0,active:true,minimum:3},
 {owner_id:'p1',material_id:'m1',version:1,active:true,minimum:4}
]});
await page.getByRole('button',{name:'Материалы',exact:true}).click();await page.getByRole('button',{name:'+ Добавить материал'}).click();await page.locator('dialog input[name=name]').fill('Тест');await page.locator('dialog input[name=sku]').fill('Н3');await page.locator('dialog button[type=submit]').click();await page.locator('dialog').waitFor({state:'detached'});assert.equal(calls.at(-1).p_payload.name,'Тест');
const photoBytes=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=1400;
  const ctx=canvas.getContext('2d');const image=ctx.createImageData(canvas.width,canvas.height);
  crypto.getRandomValues(image.data.subarray(0,65536));
  for(let offset=65536;offset<image.data.length;offset+=65536){
    crypto.getRandomValues(image.data.subarray(offset,offset+65536));
  }
  for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
  ctx.putImageData(image,0,0);
  return canvas.toDataURL('image/png').split(',')[1];
});
const sourcePhoto=Buffer.from(photoBytes,'base64');
assert.ok(sourcePhoto.length>5*1024*1024,'input exceeds the old upload limit');
await page.getByRole('button',{name:'+ Добавить материал'}).click();
await page.locator('dialog input[name=name]').fill('Тест фото');
await page.locator('dialog input[name=photo_file]').setInputFiles({name:'material.png',mimeType:'image/png',buffer:sourcePhoto});
await page.locator('dialog button[type=submit]').click();
await page.locator('dialog').waitFor({state:'detached'});
assert.equal(uploadedPhoto.type,'image/jpeg');
assert.ok(uploadedPhoto.body.length<=250*1024);
assert.equal(calls.at(-1).p_payload.photo,uploadedPhoto.name);
assert.match(uploadedPhoto.name,/\.jpg$/);
const dimensions=await page.evaluate(async bytes=>{
  const blob=await (await fetch('data:image/jpeg;base64,'+bytes)).blob();
  const bitmap=await createImageBitmap(blob);
  const size=[bitmap.width,bitmap.height];
  bitmap.close();
  return size;
},uploadedPhoto.body.toString('base64'));
assert.ok(dimensions[0]<=1000);
assert.ok(Math.abs(dimensions[0]/dimensions[1]-1800/1400)<0.01);
await page.getByRole('button',{name:'По мастерам',exact:true}).click();await page.locator('[data-quantity=m1]').fill('1,25');assert.equal(await page.locator('[data-checked=m1]').isChecked(),true);assert.equal(await page.locator('[data-checked=m2]').isChecked(),false);
await page.screenshot({path:'/private/tmp/markovka-stock-test/warehouse-mobile.png',fullPage:true});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'no mobile horizontal overflow');
fail='start';
await page.getByRole('button',{name:'Сохранить проверенные',exact:true}).first().click();
const feedback=page.locator('.wh-save-card');
await feedback.getByRole('button',{name:'Повторить сохранение'}).waitFor();
const box=await feedback.boundingBox();
assert.ok(Math.abs(box.y+box.height/2-932/2)<3,'save error centered');
const start=calls.at(-1);
assert.equal(start.p_payload.op,'start');
fail='inventory';
await feedback.getByRole('button',{name:'Повторить сохранение'}).click();
await feedback.getByRole('button',{name:'Повторить сохранение'}).waitFor();
assert.deepEqual(calls.at(-2),start,'first step retried with same unique ID');
const request=calls.at(-1);
assert.equal(request.p_payload.items.length,1);
assert.equal(request.p_payload.items[0].quantity,1.25);
page.on('dialog',dlg=>dlg.accept());await page.reload();await feedback.getByRole('button',{name:'Повторить сохранение'}).waitFor();
fail='';await feedback.getByRole('button',{name:'Повторить сохранение'}).click();
await feedback.getByText('Успешно сохранено',{exact:true}).waitFor();
assert.deepEqual(calls.at(-1),request,'inventory request preserved after reload');
await feedback.getByRole('button',{name:'Закрыть'}).click();
conflict=true;
await page.locator('[data-quantity=m1]').fill('3,5');
await page.getByRole('button',{name:'Сохранить проверенные',exact:true}).first().click();
await feedback.getByText('Остатки не сохранены',{exact:true}).waitFor();
d.balances[0].quantity=2;d.balances[0].version++;
await feedback.getByRole('button',{name:'Сверить остатки'}).click();
await feedback.waitFor({state:'detached'});
assert.equal(await page.locator('[data-quantity=m1]').inputValue(),'3,5');
assert.equal(await page.locator('[data-checked=m1]').isChecked(),false);
conflict=false;
d.materials[0].name='Н1 · Тёмно-пудровый муслин';
d.materials[0].description='Wildberries\nhttps://www.wildberries.ru/catalog/123/detail.aspx?size=9';
d.materials.push(
 {id:'m10',name:'Н10 · Муслин в точку',category_id:'c1',sku:'Н10',unit:'м',active:true,version:1},
 {id:'m3',name:'Н3 · Муслин в полоску',category_id:'c1',sku:'Н3',unit:'м',active:true,version:1},
 {id:'mb',name:'Букле бежевое',category_id:'c2',sku:'Б001',unit:'м',active:true,version:1,description:'Arben · 2 м\nhttps://www.wildberries.ru/catalog/181/detail.aspx\nАйхал · 2 м\nhttps://www.wildberries.ru/catalog/182/detail.aspx'}
);
d.categories.push({id:'c2',name:'Букле'});
d.assignments.push(...['m3','m10','mb'].map(material_id=>({warehouse_id:'w1',material_id,active:true,minimum:null,version:1})));
d.balances.push({warehouse_id:'w1',material_id:'m3',quantity:2.5,version:1,checked_at:new Date().toISOString()});
await page.reload();
await page.getByRole('button',{name:'Материалы',exact:true}).click();
assert.deepEqual(await page.locator('.wh-group').first().locator('.wh-material-name').allTextContents(),['Н1 · Тёмно-пудровый муслин','Н3 · Муслин в полоску','Н10 · Муслин в точку','Пуговицы']);
const fabricGroup=page.locator('.wh-group').first();await fabricGroup.locator('summary').click();assert.equal(await fabricGroup.locator('.wh-list').isVisible(),false);await fabricGroup.locator('summary').click();assert.equal(await fabricGroup.locator('.wh-list').isVisible(),true);
assert.equal(await page.getByRole('link',{name:'Закупить: Букле бежевое · Arben',exact:true}).getAttribute('href'),'https://www.wildberries.ru/catalog/181/detail.aspx');
assert.equal(await page.getByRole('link',{name:'Закупить: Букле бежевое · Айхал',exact:true}).getAttribute('href'),'https://www.wildberries.ru/catalog/182/detail.aspx');
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await page.screenshot({path:'/private/tmp/markovka-stock-test/catalog-compact.png',fullPage:true});
await page.getByRole('button',{name:'По мастерам',exact:true}).click();
const callsBefore=calls.length;
await page.getByRole('button',{name:'Как видит мастер'}).click();
await page.getByRole('heading',{name:'Мой склад'}).waitFor();
assert.equal(await page.getByRole('button',{name:'Сохранить проверенные'}).first().isDisabled(),true);
assert.equal(await page.getByRole('button',{name:'Исправить',exact:true}).count(),0);
await page.getByRole('button',{name:'Вернуться'}).click();
assert.equal(calls.length,callsBefore);
admin=false;await page.reload();await page.getByRole('heading',{name:'Мой склад'}).waitFor();assert.equal(await page.getByRole('button',{name:'+ Добавить материал'}).count(),0);assert.equal(await page.getByRole('button',{name:'Исправить',exact:true}).count(),0);
await page.screenshot({path:'/private/tmp/markovka-stock-test/master-compact.png',fullPage:true});
assert.deepEqual(errors,[]);console.log('PASS mobile layout, material form, explicit checks, partial inventory, persisted retry, master UI');await browser.close();
