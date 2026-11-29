import type { Actor, Role } from "./auth.ts";

export type OrderInput = { menuItemId: string; quantity: number; modifier: string };
type Line = OrderInput & { name: string; unitPricePaise: number };
type Table = { id: string; name: string; seats: number; sessionId: string | null; totalPaise: number };
type MenuRow = { id: string; name: string; category: string; pricePaise: number; modifiers: string };
type TicketRow = { id: string; tableId: string; sessionId: string; status: string; createdAt: string; items: string };
type ReceiptRow = { id: string; tableId: string; tableName: string; sessionId: string; totalPaise: number; createdAt: string };
type Scope = { db: D1Database; actor: Actor };
type TicketStatus = "preparing" | "ready" | "cancelled";

export class RestaurantError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function permit(actor: Actor, role: Role) {
  if (actor.role !== "manager" && actor.role !== role) {
    throw new RestaurantError(403, "Your role cannot perform this action.");
  }
}

const recentReceipts = `SELECT receipt_id id, table_id tableId, receipt_table_name tableName,
  id sessionId, total_paise totalPaise, closed_at createdAt FROM table_sessions
  WHERE restaurant_id=? AND closed_at IS NOT NULL ORDER BY closed_at DESC,id LIMIT 50`;

export async function state({ db, actor }: Scope) {
  const rid = actor.restaurantId;
  const statements = [
    db.prepare("SELECT id,name FROM restaurants WHERE id=?").bind(rid),
    db.prepare(`SELECT t.id,t.name,t.seats,s.id sessionId,
      (SELECT COALESCE(SUM(k.total_paise),0) FROM tickets k
        WHERE k.restaurant_id=t.restaurant_id AND k.session_id=s.id AND k.status!='cancelled') totalPaise
      FROM dining_tables t LEFT JOIN table_sessions s
      ON s.restaurant_id=t.restaurant_id AND s.table_id=t.id AND s.closed_at IS NULL
      WHERE t.restaurant_id=? ORDER BY t.name,t.id`).bind(rid),
    db.prepare(`SELECT id,name,category,price_paise pricePaise,modifiers FROM menu_items
      WHERE restaurant_id=? AND available=1 ORDER BY category,name`).bind(rid),
    db.prepare(`SELECT k.id,s.table_id tableId,s.id sessionId,k.status,k.created_at createdAt,k.items
      FROM table_sessions s JOIN tickets k ON k.restaurant_id=s.restaurant_id AND k.session_id=s.id
      WHERE s.restaurant_id=? AND s.closed_at IS NULL ORDER BY k.created_at,k.id`).bind(rid),
  ];
  if (actor.role === "cashier" || actor.role === "manager") {
    statements.push(db.prepare(recentReceipts).bind(rid),
      db.prepare(`SELECT k.session_id sessionId,k.items FROM tickets k
        JOIN (${recentReceipts}) r ON r.sessionId=k.session_id
        WHERE k.restaurant_id=? AND k.status!='cancelled' ORDER BY k.created_at,k.id`).bind(rid,rid));
  }
  const [restaurant, tables, menu, tickets, receipts, soldItems] = await db.batch(statements);
  if (!restaurant.results.length) throw new RestaurantError(404, "Restaurant unavailable.");
  const linesBySession = new Map<string, Line[]>();
  for (const row of (soldItems?.results ?? []) as { sessionId: string; items: string }[]) {
    let lines = linesBySession.get(row.sessionId);
    if (!lines) { lines = []; linesBySession.set(row.sessionId, lines); }
    lines.push(...JSON.parse(row.items) as Line[]);
  }
  return {
    restaurant: restaurant.results[0],
    tables: tables.results as Table[],
    menu: (menu.results as MenuRow[]).map(m => ({ ...m, modifiers: JSON.parse(m.modifiers) as string[] })),
    orders: (tickets.results as TicketRow[]).map(k => ({ ...k, items: JSON.parse(k.items) as Line[] })),
    receipts: ((receipts?.results ?? []) as ReceiptRow[]).map(r => ({ ...r, items: linesBySession.get(r.sessionId) ?? [] })),
  };
}

export async function openTable({ db, actor }: Scope, tableId: string, id: string) {
  permit(actor, "waiter");
  const rid = actor.restaurantId;
  const [,read] = await db.batch([
    db.prepare(`INSERT INTO table_sessions(restaurant_id,id,table_id,opened_by)
      SELECT restaurant_id,?,id,? FROM dining_tables WHERE restaurant_id=? AND id=?
      ON CONFLICT DO NOTHING`).bind(id,actor.id,rid,tableId),
    db.prepare(`SELECT id FROM table_sessions WHERE restaurant_id=? AND table_id=? AND id=?
      AND opened_by=? AND closed_at IS NULL`).bind(rid,tableId,id,actor.id),
  ]);
  if (!read.results.length) throw new RestaurantError(409, "Could not open this table. Refresh the floor.");
  return { sessionId: id };
}

// Validate every line and capture its current price in the same statement that
// checks the session is open. A missing menu match rejects the whole ticket.
const insertTicket = `WITH raw AS (
    SELECT CAST(key AS INTEGER) position, value->>'menuItemId' item_id,
      value->>'quantity' qty,value->>'modifier' modifier FROM json_each(?)
  ), priced AS (
    SELECT raw.*, m.name,m.price_paise FROM raw JOIN menu_items m ON m.restaurant_id=?
      AND m.id=raw.item_id AND m.available=1
    WHERE typeof(qty)='integer' AND qty BETWEEN 1 AND 99
      AND (modifier='' OR EXISTS(SELECT 1 FROM json_each(m.modifiers) WHERE value=modifier))
  ), snapshot AS (
    SELECT COUNT(*) n, SUM(qty*price_paise) total,
      json_group_array(json_object('menuItemId',item_id,'name',name,'quantity',qty,
        'unitPricePaise',price_paise,'modifier',modifier)) items
    FROM (SELECT * FROM priced ORDER BY position)
  )
  INSERT INTO tickets(restaurant_id,id,session_id,confirmed_by,input_items,items,total_paise,changed_by)
    SELECT s.restaurant_id,?,s.id,?,?,snapshot.items,snapshot.total,? FROM table_sessions s,snapshot
    WHERE s.restaurant_id=? AND s.id=? AND s.table_id=? AND s.closed_at IS NULL
      AND snapshot.n=(SELECT COUNT(*) FROM raw) AND snapshot.n BETWEEN 1 AND 40
    ON CONFLICT(restaurant_id,id) DO NOTHING`;

export async function confirmOrder({ db, actor }: Scope, tableId: string, sessionId: string, id: string, items: OrderInput[]) {
  permit(actor, "waiter");
  const rid = actor.restaurantId;
  const input = JSON.stringify(items);
  const [,read] = await db.batch([
    db.prepare(insertTicket).bind(input,rid,id,actor.id,input,actor.id,rid,sessionId,tableId),
    db.prepare(`SELECT k.id FROM tickets k JOIN table_sessions s ON s.restaurant_id=k.restaurant_id AND s.id=k.session_id
      WHERE k.restaurant_id=? AND s.table_id=? AND s.id=? AND k.id=? AND k.confirmed_by=? AND k.input_items=?`)
      .bind(rid,tableId,sessionId,id,actor.id,input),
  ]);
  if (!read.results.length) throw new RestaurantError(409, "Order was not accepted. Check the table, session and current menu.");
  return { orderId: id };
}

export async function changeStatus({ db, actor }: Scope, orderId: string, status: TicketStatus, reason: string | null = null) {
  permit(actor, status === "cancelled" ? "manager" : "kitchen");
  const rid = actor.restaurantId;
  const [,read] = await db.batch([
    db.prepare(`UPDATE tickets SET status=?,changed_by=?,cancel_reason=?
      WHERE restaurant_id=? AND id=? AND
        ((?='preparing' AND status='queued') OR (?='ready' AND status='preparing') OR (?='cancelled' AND status!='cancelled'))
      AND EXISTS(SELECT 1 FROM table_sessions s WHERE s.restaurant_id=tickets.restaurant_id
        AND s.id=tickets.session_id AND s.closed_at IS NULL)`)
      .bind(status,actor.id,reason,rid,orderId,status,status,status),
    db.prepare(`SELECT id FROM tickets WHERE restaurant_id=? AND id=? AND status=? AND
      (?<>'cancelled' OR (changed_by=? AND cancel_reason=?))`).bind(rid,orderId,status,status,actor.id,reason),
  ]);
  if (!read.results.length) throw new RestaurantError(409, "This ticket is unavailable for that change.");
  return { orderId, status };
}

export async function checkout({ db, actor }: Scope, tableId: string, sessionId: string, receiptId: string, expected: number) {
  permit(actor, "cashier");
  const rid = actor.restaurantId;
  const [,read] = await db.batch([
    db.prepare(`WITH bill AS (
        SELECT COALESCE(SUM(total_paise),0) total,
          COUNT(*) FILTER(WHERE status<>'ready') waiting FROM tickets
          WHERE restaurant_id=? AND session_id=? AND status<>'cancelled'
      )
      UPDATE OR IGNORE table_sessions SET closed_by=?,closed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        total_paise=(SELECT total FROM bill),receipt_id=?,
        receipt_table_name=(SELECT name FROM dining_tables WHERE restaurant_id=? AND id=?)
      WHERE restaurant_id=? AND table_id=? AND id=? AND closed_at IS NULL
        AND (SELECT waiting FROM bill)=0 AND (SELECT total FROM bill)=?`)
      .bind(rid,sessionId,actor.id,receiptId,rid,tableId,rid,tableId,sessionId,expected),
    db.prepare(`SELECT id FROM table_sessions WHERE restaurant_id=? AND id=? AND table_id=? AND receipt_id=?
      AND total_paise=? AND closed_by=?`).bind(rid,sessionId,tableId,receiptId,expected,actor.id),
  ]);
  if (!read.results.length) throw new RestaurantError(409, "Review the current bill and ensure all tickets are ready.");
  return { receiptId };
}
