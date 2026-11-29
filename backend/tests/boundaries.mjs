import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domain } from '../src/domain.ts';
import { ai } from '../src/ai.ts';
import { as, connect, init } from './sqlite.mjs';

function post(path, body) {
  return new Request('http://localhost/api/' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
}

test('manual order through the request handlers with separate staff roles', async () => {
  const { db, native } = connect();
  try {
    init(native);
    const env = { DB: db };
    const send = (role, path, body) => domain(post(path, body), env, as(db, role).actor);
    const state = async role => (await domain(new Request('http://localhost/api/state'), env, as(db, role).actor)).json();
    const sessionId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    const order = { sessionId, requestId: orderId, confirmed: true, items: [{ menuItemId: 'dosa', quantity: 2 }] };
    assert.equal((await send('waiter','tables/t1/open',{requestId: sessionId})).status,200);
    assert.equal((await send('waiter','tables/t1/orders',{...order, confirmed:false})).status,400);
    assert.equal((await send('waiter','tables/t1/orders',{...order, pricePaise:1})).status,400);
    assert.equal((await state('kitchen')).orders.length,0);
    assert.equal((await send('waiter','tables/t1/orders',order)).status,200);
    assert.equal((await send('waiter','tables/t1/orders',order)).status,200);
    assert.equal((await state('kitchen')).orders.length,1);
    const statusPath = 'orders/' + orderId + '/status';
    assert.equal((await send('waiter',statusPath,{status:'preparing'})).status,403);
    for (const status of ['preparing','ready']) {
      assert.equal((await send('kitchen',statusPath,{status})).status,200);
      assert.equal((await state('cashier')).orders[0].status,status);
    }
    const payment = { sessionId, requestId:crypto.randomUUID(), expectedTotalPaise:19000 };
    assert.equal((await send('cashier','tables/t1/checkout',payment)).status,200);
    const [receipt] = (await state('cashier')).receipts;
    assert.equal(receipt.totalPaise,19000);
    assert.equal(receipt.items[0].quantity,2);
    assert.equal(receipt.items[0].unitPricePaise,9500);
  } finally { native.close(); }
});

test('AI disabled or unauthorized returns before any catalog or provider access', async () => {
  const request = () => post('interpret',{transcript:'Two masala dosas'});
  assert.equal((await ai(request(),{AI_ENABLED:'true'},{role:'waiter'})).status,503);
  assert.equal((await ai(request(),{AI_ENABLED:'false'},{role:'waiter'})).status,503);
  assert.equal((await ai(request(),{AI_ENABLED:'true'},{role:'cashier'})).status,403);
});

test('model suggestions retain missing phrases and cannot change prices or write orders', async t => {
  const original = 'दो चाय, एक लस्सी';
  const line = {phrase:'दो चाय',menuItemId:'chai',quantity:2,modifications:[]};
  let generated = {lines:[line]};
  const { native } = connect();
  try {
    init(native);
    const env = {
      AI_ENABLED:'true', GEMINI_API_KEY:'unit-test-only',
      DB: {prepare(sql) {return {bind(rid) {return {all() {return {results:native.prepare(sql).all(rid)};}};}};}}
    };
    t.mock.method(globalThis,'fetch', async () => Response.json({ candidates:[{
      finishReason:'STOP',content:{parts:[{text:JSON.stringify(generated)}]}
    }]}));
    const draft = () => ai(post('interpret',{transcript:original}),env,{role:'waiter',restaurantId:'r1'});
    assert.deepEqual(await (await draft()).json(),{
      items:[{menuItemId:'chai',quantity:2,modifications:[]}],unmatched:[', एक लस्सी']
    });
    generated = {lines:[{...line,unitPricePaise:5}]};
    assert.equal((await draft()).status,502);
    generated = {lines:[{...line,menuItemId:'unlisted'}]};
    assert.deepEqual((await (await draft()).json()).items,[]);
    assert.equal(native.prepare('SELECT count(*) AS n FROM tickets').get().n,0);
  } finally {native.close();}
});
