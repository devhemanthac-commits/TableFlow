import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { as, connect, init } from './sqlite.mjs';
import { changeStatus, checkout, confirmOrder, openTable } from '../src/restaurant.ts';

const items = [{menuItemId:'chai',quantity:1,modifier:''}];

// Each participant has its own database connection and receives the start
// message only after both have opened the same database file.
async function race(path, sessionId, operations) {
  const threads = operations.map(operation => new Worker(new URL(import.meta.url), {
    workerData:{path,sessionId,...operation}
  }));
  try {
    const messages = threads.map(thread => new Promise((resolve,reject) => {
      thread.once('message',resolve);
      thread.once('error',reject);
    }));
    await Promise.all(messages);
    return await Promise.all(threads.map(thread => new Promise((resolve,reject) => {
      thread.once('error',reject);
      thread.once('message',resolve);
      thread.postMessage('start');
    })));
  } finally { await Promise.all(threads.map(thread=>thread.terminate())); }
}

if (isMainThread) {
  test('duplicate confirmation and checkout racing an additional order', async () => {
    const dir = mkdtempSync(join(tmpdir(),'tableflow-race-'));
    const path = join(dir,'test.sqlite');
    const {native,db} = connect(path);
    try {
      native.exec('PRAGMA journal_mode=WAL');
      init(native);
      const sessionId = randomUUID();
      const order = {kind:'confirm',id:randomUUID()};
      await openTable(as(db,'waiter'),'t1',sessionId);
      assert.deepEqual(await race(path,sessionId,[order,order]),[200,200]);
      assert.equal(native.prepare('SELECT count(*) AS n FROM tickets').get().n,1);
      await changeStatus(as(db,'kitchen'),order.id,'preparing');
      await changeStatus(as(db,'kitchen'),order.id,'ready');
      const results = await race(path,sessionId,[
        {kind:'checkout',id:randomUUID()}, {kind:'confirm',id:randomUUID()}
      ]);
      assert.deepEqual([...results].sort(),[200,409]);
      const session = native.prepare('SELECT closed_at,total_paise FROM table_sessions').get();
      const paid = results[0] === 200;
      assert.equal(Boolean(session.closed_at),paid);
      assert.equal(session.total_paise,paid ? 3500 : null);
      assert.equal(native.prepare('SELECT count(*) AS n FROM tickets').get().n,paid ? 1 : 2);
    } finally { native.close(); rmSync(dir,{recursive:true,force:true}); }
  });
} else {
  const {path,sessionId,kind,id} = workerData;
  const {native,db} = connect(path);
  parentPort.once('message', async () => {
    let status = 200;
    try {
      if (kind === 'checkout') await checkout(as(db,'cashier'),'t1',sessionId,id,3500);
      else await confirmOrder(as(db,'waiter'),'t1',sessionId,id,items);
    } catch (error) { if (error.status !== 409) throw error; status=409; }
    finally { native.close(); }
    parentPort.postMessage(status);
  });
  parentPort.postMessage('ready');
}
