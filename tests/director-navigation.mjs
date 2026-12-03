import fs from 'node:fs';
import assert from 'node:assert/strict';

const source=fs.readFileSync('index.html','utf8');

assert.match(source,/role==='director'\?\['overview','list','week'\]/,'Dasha primary navigation begins with personal overview');
assert.match(source,/overview:'Заказы, оплата и отправка — что требует внимания'/,'overview description remains defined');
assert.match(source,/payments:'Выплаты по заказам и сотрудникам'/,'payments has a clear description in More');

console.log('PASS Dasha primary navigation and More sections');
