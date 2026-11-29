export type Role = 'waiter' | 'kitchen' | 'cashier' | 'manager'
export type Me = { user: { id: string; name: string; email: string; role: Role; restaurantId: string }; aiEnabled: boolean; development: boolean }
export type Table = { id: string; name: string; seats: number; sessionId: string | null }
export type MenuItem = { id: string; name: string; category: string; pricePaise: number; modifiers: string[] }
export type Line = { menuItemId: string; name: string; quantity: number; unitPricePaise: number; modifier: string }
export type Order = { id: string; sessionId: string; tableId: string; status: 'queued' | 'preparing' | 'ready' | 'cancelled'; createdAt: string; items: Line[] }
export type Receipt = { id: string; tableId: string; tableName: string; sessionId: string; totalPaise: number; createdAt: string; items: Line[] }
export type State = { restaurant: { id: string; name: string }; tables: Table[]; menu: MenuItem[]; orders: Order[]; receipts: Receipt[] }
export type DraftLine = { menuItemId: string; quantity: number; modifier?: string }
export const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100)
export const lineTotal = (lines: Line[]) => lines.reduce((sum, line) => sum + line.quantity * line.unitPricePaise, 0)
export const dateTime = (value: string) => new Date(value).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const message = (err: unknown) => err instanceof Error ? err.message : 'Request failed.'
export class ApiError extends Error {
  status: number
  development: boolean
  constructor(status: number, error: string, development = false) {
    super(error)
    this.status = status
    this.development = development
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const blob = body instanceof Blob
  let response: Response
  try {
    response = await fetch('/api' + path, {
      credentials: 'same-origin', cache: 'no-store', method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined || blob ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : blob ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(35_000),
    })
  } catch { throw new ApiError(0, 'Connection interrupted. Check your connection and retry.') }
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) throw new ApiError(response.status, data?.error || 'Service unavailable. Please retry.', data?.development === true)
  return data as T
}
