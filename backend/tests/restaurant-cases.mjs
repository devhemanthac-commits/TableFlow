import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
import { as, connect, init } from "./sqlite.mjs";
import { state, openTable, confirmOrder, changeStatus, checkout } from "../src/restaurant.ts";

const dosa = { menuItemId: "dosa", quantity: 2, modifier: "No ghee" };

export function registerRestaurantCases(test) {
  function run(name, fn) {
    test(name, async () => {
      const { native, db } = connect();
      try {
        init(native);
        await fn({ native, db, waiter: as(db,"waiter"), kitchen: as(db,"kitchen"),
          cashier: as(db,"cashier"), manager: as(db,"manager") });
      } finally { native.close(); }
    });
  }

  run("seed reapplication preserves a confirmed table and an updated menu", async ({ native, waiter }) => {
    const sid = uuid();
    await openTable(waiter,"t1",sid);
    await confirmOrder(waiter,"t1",sid,uuid(),[dosa]);
    native.exec("UPDATE menu_items SET price_paise=12000 WHERE id='dosa' AND restaurant_id='r1'");
    native.exec(readFileSync(new URL("../seed.sql", import.meta.url),"utf8"));
    const snapshot = await state(waiter);
    assert.equal(snapshot.menu.find(m => m.id === "dosa").pricePaise,12000);
    assert.equal(snapshot.orders[0].items[0].unitPricePaise,9500);
    assert.equal(snapshot.tables[0].sessionId,sid);
  });

  run("two simultaneous table sessions, extra orders, kitchen and printable receipt", async ({ waiter, kitchen, cashier }) => {
    const [first,second,o1,o2,o3,receipt] = Array.from({length:6},uuidFn);
    await Promise.all([openTable(waiter,"t1",first),openTable(waiter,"t2",second)]);
    const coffee = {menuItemId:"coffee",quantity:1,modifier:""};
    await Promise.all([
      confirmOrder(waiter,"t1",first,o1,[dosa]),
      confirmOrder(waiter,"t2",second,o2,[coffee]),
    ]);
    await confirmOrder(waiter,"t1",first,o3,[coffee]);
    const live = await state(cashier);
    assert.deepEqual(live.tables.slice(0,2).map(t => t.totalPaise),[24000,5000]);
    for (const id of [o1,o3]) {
      await changeStatus(kitchen,id,"preparing");
      await changeStatus(kitchen,id,"ready");
    }
    await checkout(cashier,"t1",first,receipt,24000);
    const snapshot = await state(cashier);
    assert.equal(snapshot.receipts.length,1);
    assert.equal(snapshot.receipts[0].totalPaise,24000);
    assert.equal(snapshot.receipts[0].items.length,2);
    assert.equal(snapshot.receipts[0].tableName,"Table 01");
    assert.equal(snapshot.receipts[0].id,receipt);
    assert.equal(snapshot.tables[0].sessionId,null);
    assert.equal(snapshot.tables[1].sessionId,second);
    assert.deepEqual(snapshot.orders.map(o => [o.id,o.tableId,o.status]),[[o2,"t2","queued"]]);
  });

  run("concurrent retries share one confirmation, one checkout and one audit trail", async ({ native, waiter, kitchen, cashier }) => {
    const [sid,oid,rid] = Array.from({length:3},uuidFn);
    await Promise.all([openTable(waiter,"t1",sid),openTable(waiter,"t1",sid)]);
    await Promise.all(Array.from({length:8},() => confirmOrder(waiter,"t1",sid,oid,[dosa])));
    await assert.rejects(confirmOrder(waiter,"t1",sid,oid,[{...dosa,quantity:3}]),{status:409});
    await changeStatus(kitchen,oid,"preparing");
    await changeStatus(kitchen,oid,"ready");
    await Promise.all([checkout(cashier,"t1",sid,rid,19000),checkout(cashier,"t1",sid,rid,19000)]);
    await assert.rejects(checkout(cashier,"t1",sid,uuid(),19000),{status:409});
    await confirmOrder(waiter,"t1",sid,oid,[dosa]);
    await assert.rejects(confirmOrder(waiter,"t1",sid,uuid(),[dosa]),{status:409});
    const events = native.prepare("SELECT event FROM audit_log ORDER BY id").all().map(e => e.event);
    assert.deepEqual(events,["session.open","order.confirmed","order.preparing","order.ready","session.checkout"]);
  });

  run("menu validation and same-table checks reject the entire submitted ticket", async ({ waiter }) => {
    const sid = uuid();
    await openTable(waiter,"t1",sid);
    for (const invalid of [{ ...dosa, modifier:"unknown" }, { ...dosa, quantity:0 },
      { ...dosa, quantity:100 }, { ...dosa, menuItemId:"unknown" }]) {
      await assert.rejects(confirmOrder(waiter,"t1",sid,uuid(),[dosa,invalid]),{status:409});
    }
    await assert.rejects(confirmOrder(waiter,"t2",sid,uuid(),[dosa]),{status:409});
    assert.equal((await state(waiter)).orders.length,0);
  });

  run("tenant boundaries and role permissions hold with overlapping table and item IDs", async ({ db, waiter, kitchen, cashier }) => {
    const sid = uuid(), oid = uuid();
    await openTable(waiter,"t1",sid);
    await confirmOrder(waiter,"t1",sid,oid,[dosa]);
    await assert.rejects(changeStatus(as(db,"manager","r2"),oid,"cancelled","Customer correction"),{status:409});
    await assert.rejects(confirmOrder(as(db,"waiter","r2"),"t1",sid,uuid(),[dosa]),{status:409});
    await assert.rejects(openTable(cashier,"t3",uuid()),{status:403});
    await assert.rejects(changeStatus(waiter,oid,"ready"),{status:403});
    await assert.rejects(changeStatus(kitchen,oid,"cancelled","Customer correction"),{status:403});
    await assert.rejects(checkout(waiter,"t1",sid,uuid(),19000),{status:403});
    assert.equal((await state(as(db,"manager","r2"))).orders.length,0);
    assert.equal((await state(kitchen)).orders[0].status,"queued");
  });

  run("checkout guards total and kitchen completion; cancellation preserves history and removes charge", async ({ waiter,kitchen,cashier,manager,native }) => {
    const sid = uuid(), oid = uuid();
    await openTable(waiter,"t1",sid);
    await confirmOrder(waiter,"t1",sid,oid,[dosa]);
    await assert.rejects(changeStatus(kitchen,oid,"ready"),{status:409});
    await assert.rejects(checkout(cashier,"t1",sid,uuid(),19000),{status:409});
    await changeStatus(kitchen,oid,"preparing");
    await changeStatus(kitchen,oid,"ready");
    await assert.rejects(checkout(cashier,"t1",sid,uuid(),18999),{status:409});
    await changeStatus(manager,oid,"cancelled","Incorrect table readback");
    assert.equal(native.prepare("SELECT reason FROM audit_log WHERE event='order.cancelled'").get().reason,"Incorrect table readback");
    await checkout(cashier,"t1",sid,uuid(),0);
    assert.equal((await state(cashier)).receipts[0].items.length,0);
    assert.equal((await state(waiter)).receipts.length,0);
  });
}
function uuidFn() { return uuid(); }
