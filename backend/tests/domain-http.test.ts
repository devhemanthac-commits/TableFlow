import { expect, it } from "vitest";
import { domain } from "../src/domain";
import { connect, init, as } from "./sqlite.mjs";

it("requires an explicit confirmation and refuses client-provided menu prices or restaurant identity", async () => {
  const {native,db} = connect();
  try {
    init(native);
    const scope = as(db,"waiter");
    const env = { DB: db as unknown as D1Database };
    async function post(path: string, data: unknown) {
      return domain(new Request("http://localhost" + path, {
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data),
      }),env,scope.actor);
    }
    const sessionId = crypto.randomUUID();
    expect((await post("/api/tables/t1/open",{requestId:sessionId})).status).toBe(200);
    const base = { sessionId, requestId:crypto.randomUUID(), items:[{menuItemId:"dosa",quantity:1}] };
    for (const payload of [
      base,
      {...base,confirmed:false},
      {...base,confirmed:true,restaurantId:"r2"},
      {...base,confirmed:true,items:[{...base.items[0],unitPricePaise:1}]},
      {...base,confirmed:true,items:[{...base.items[0],quantity:1.5}]},
    ]) expect((await post("/api/tables/t1/orders",payload)).status).toBe(400);
    expect(native.prepare("SELECT COUNT(*) n FROM tickets").get().n).toBe(0);
    expect((await post("/api/tables/t1/orders",{...base,confirmed:true})).status).toBe(200);
    expect(native.prepare("SELECT total_paise FROM tickets").get().total_paise).toBe(9500);
  } finally { native.close(); }
});
