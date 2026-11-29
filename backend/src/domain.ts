import { z } from "zod";
import type { Actor } from "./auth.ts";
import { changeStatus, checkout, confirmOrder, openTable, RestaurantError, state } from "./restaurant.ts";

const openInput = z.strictObject({ requestId: z.uuid() });
const orderInput = openInput.extend({
  sessionId: z.uuid(),
  confirmed: z.literal(true),
  items: z.array(z.strictObject({
    menuItemId: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(99),
    modifier: z.string().max(120).default(""),
  })).min(1).max(40),
});
const checkoutInput = openInput.extend({
  sessionId: z.uuid(),
  expectedTotalPaise: z.number().int().nonnegative(),
});
const statusInput = z.strictObject({ status: z.enum(["preparing", "ready"]) });
const cancelInput = z.strictObject({ reason: z.string().trim().min(1).max(200) });

export async function domain(request: Request, env: { DB: D1Database }, actor: Actor): Promise<Response> {
  const path = new URL(request.url).pathname;
  const scope = { db: env.DB, actor };
  try {
    if (request.method === "GET" && path === "/api/state") {
      return Response.json(await state(scope));
    }
    const table = /^\/api\/tables\/([^/]+)\/(open|orders|checkout)$/.exec(path);
    const ticket = /^\/api\/orders\/([^/]+)\/(status|cancel)$/.exec(path);
    if (request.method !== "POST" || (!table && !ticket)) {
      throw new RestaurantError(404, "Unknown endpoint.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new RestaurantError(415, "JSON required.");
    }
    const body: unknown = await request.json().catch(() => null);
    if (table) {
      const [,id,action] = table;
      if (action === "open") return Response.json(await openTable(scope,id,openInput.parse(body).requestId));
      if (action === "orders") {
        const input = orderInput.parse(body);
        return Response.json(await confirmOrder(scope,id,input.sessionId,input.requestId,input.items));
      }
      const input = checkoutInput.parse(body);
      return Response.json(await checkout(scope,id,input.sessionId,input.requestId,input.expectedTotalPaise));
    }
    if (ticket && ticket[2] === "cancel") {
      return Response.json(await changeStatus(scope,ticket[1],"cancelled",cancelInput.parse(body).reason));
    }
    if (ticket) return Response.json(await changeStatus(scope,ticket[1],statusInput.parse(body).status));
    throw new RestaurantError(404, "Unknown endpoint.");
  } catch (err) {
    if (err instanceof z.ZodError) return Response.json({ error: "Invalid request. Check the item, quantity and confirmation." }, { status: 400 });
    if (err instanceof RestaurantError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
