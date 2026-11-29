import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { as, connect, init } from "./sqlite.mjs";
import { changeStatus, checkout, confirmOrder, openTable, state } from "../src/restaurant.ts";

const restaurants = 100;
const workers = 8;
const line = { menuItemId: "dosa", quantity: 2, modifier: "" };

async function exercise({ path, worker }) {
  const { native, db } = connect(path);
  const latency = [];
  async function measure(op, ...args) {
    const started = performance.now();
    await op(...args);
    latency.push(performance.now() - started);
  }
  try {
    for (let n = worker; n < restaurants; n += workers) {
      const rid = "bench-" + n;
      const waiter = as(db,"waiter",rid), kitchen = as(db,"kitchen",rid), cashier = as(db,"cashier",rid);
      const tables = ["t1","t2"].map(table => ({table, sid:uuid(), oid:uuid(), receipt:uuid()}));
      for (const {table,sid,oid} of tables) {
        await measure(openTable,waiter,table,sid);
        await measure(confirmOrder,waiter,table,sid,oid,[line]);
        await measure(confirmOrder,waiter,table,sid,oid,[line]);
      }
      assert.equal((await state(kitchen)).orders.length,2);
      for (const {table,sid,oid,receipt} of tables) {
        await measure(changeStatus,kitchen,oid,"preparing");
        await measure(changeStatus,kitchen,oid,"ready");
        await measure(checkout,cashier,table,sid,receipt,19000);
        await measure(checkout,cashier,table,sid,receipt,19000);
      }
      const snapshot = await state(cashier);
      assert.equal(snapshot.receipts.length,2);
      assert.equal(snapshot.orders.length,0);
      for (const r of snapshot.receipts) {
        assert.equal(r.totalPaise,19000);
        assert.deepEqual(r.items,[{...line,unitPricePaise:9500,name:"Masala dosa"}]);
      }
    }
    return latency;
  } finally { native.close(); }
}

async function benchmark() {
  const dir = mkdtempSync(join(tmpdir(),"tableflow-bench-"));
  const path = join(dir,"test.sqlite");
  const { native } = connect(path);
  try {
    native.exec("PRAGMA journal_mode=WAL");
    init(native);
    native.exec("BEGIN");
    for (let n=0; n<restaurants; n++) {
      const rid = "bench-" + n;
      native.prepare("INSERT INTO restaurants VALUES (?,?)").run(rid,rid);
      native.prepare("INSERT INTO dining_tables SELECT ?,id,name,seats FROM dining_tables WHERE restaurant_id='r1' AND id IN ('t1','t2')").run(rid);
      native.prepare("INSERT INTO menu_items SELECT ?,id,name,category,price_paise,modifiers,available FROM menu_items WHERE restaurant_id='r1' AND id='dosa'").run(rid);
    }
    native.exec("COMMIT");
    const started = performance.now();
    const results = await Promise.allSettled(Array.from({length:workers},(_,worker) => new Promise((resolve,reject) => {
      const thread = new Worker(new URL(import.meta.url),{workerData:{ worker,path }});
      let latencies;
      thread.on("message", value => { latencies = value; });
      thread.on("error",reject);
      thread.on("exit",code => code === 0 && latencies ? resolve(latencies) : reject(Error("Worker failed")));
    })));
    const elapsed = (performance.now() - started) / 1000;
    for (const res of results) if (res.status === "rejected") throw res.reason;
    const latency = results.flatMap(res => res.value).sort((a,b) => a-b);
    const percentile = p => +latency[Math.ceil(latency.length * p) - 1].toFixed(3);
    const totals = native.prepare("SELECT COUNT(*) receipts,SUM(total_paise) paise FROM table_sessions WHERE closed_at IS NOT NULL").get();
    assert.equal(totals.receipts, 200);
    assert.equal(totals.paise, 3800000);
    assert.equal(native.prepare("SELECT COUNT(*) n FROM tickets").get().n,200);
    assert.equal(native.prepare("SELECT COUNT(*) n FROM audit_log").get().n,1000);
    console.log(JSON.stringify({ engine:"node:sqlite WAL", restaurants, workers, receipts:totals.receipts,
      totalPaise:totals.paise, mutations:latency.length, errors:0, elapsedSeconds:+elapsed.toFixed(3),
      mutationsPerSecond:+(latency.length/elapsed).toFixed(1),
      latencyMs:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:percentile(1)} },null,2));
  } finally {
    native.close();
    rmSync(dir,{recursive:true,force:true});
  }
}

if (isMainThread) await benchmark();
else parentPort.postMessage(await exercise(workerData));
