import { test, expect, type Page } from '@playwright/test'
import type { State } from '../src/api'

async function signIn(page: Page, role: 'waiter' | 'kitchen' | 'cashier') {
  await page.goto('/')
  await page.getByLabel('Email address').fill(role + '@tableflow.test')
  await page.getByLabel('Password', { exact: true }).fill('TableFlow-Local1!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

async function state(page: Page): Promise<State> {
  const response = await page.request.get('/api/state')
  expect(response.ok()).toBeTruthy()
  return response.json()
}

test('dictation stays a draft while the waiter checks unmatched words', async ({ page }) => {
  const label = 'Masala <em>dosa</em>'
  const unclear = '<b>side dish</b>'
  const transcript = 'एक डोसा और ' + unclear
  const restaurant = { id: 'r1', name: 'Malabar House' }
  const fixture: State = {
    restaurant, tables: [{ id: 't1', name: 'Table 01', seats: 2, sessionId: 'current-session' }],
    menu: [{ id: 'dosa', name: label, category: 'Tiffin', pricePaise: 9500, modifiers: [] }],
    orders: [], receipts: [],
  }
  await page.route('**/api/me', route => route.fulfill({ json: {
    user: { id: 'waiter', email: 'waiter@tableflow.test', name: 'Anu', restaurantId: restaurant.id, role: 'waiter' },
    aiEnabled: true, development: true,
  } }))
  await page.route('**/api/state', route => route.fulfill({ json: fixture }))
  await page.route('**/api/interpret', route => {
    expect(route.request().postDataJSON()).toEqual({ transcript })
    return route.fulfill({ json: { items: [{ menuItemId: 'dosa', quantity: 1, modifications: [] }], unmatched: [unclear] } })
  })
  let submissions = 0
  await page.route('**/api/tables/*/orders', route => {
    submissions++
    return route.fulfill({ status: 409, json: { error: 'Unexpected confirmation' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Table 01.*Occupied/ }).click()
  await page.getByLabel('Order transcript').fill(transcript)
  await page.getByRole('button', { name: 'Extract items for review' }).click()
  await expect(page.getByText(unclear, { exact: true })).toBeVisible()
  await expect(page.locator('.draft-line')).toContainText(label)
  await expect(page.locator('.draft-line em, .warning li b')).toHaveCount(0)
  const review = page.getByRole('button', { name: 'Review order' })
  await expect(review).toBeDisabled()
  await page.getByRole('button', { name: 'Mark items checked' }).click()
  await review.click()
  await expect(page.getByRole('button', { name: 'Confirm and send to kitchen' })).toBeVisible()
  expect(submissions).toBe(0)
})

for (const loseResponse of [false, true]) {
  test(loseResponse ? 'retry after a lost acknowledgement bills exactly once' : 'waiter to kitchen to printable receipt', async ({ page, browser, baseURL }) => {
    const kitchen = await browser.newPage({ baseURL })
    const cashier = await browser.newPage({ baseURL })
    try {
      await Promise.all([signIn(page, 'waiter'), signIn(kitchen, 'kitchen'), signIn(cashier, 'cashier')])
      const initial = await state(page)
      const table = initial.tables.find(t => !t.sessionId)
      if (!table) throw Error('The browser test requires one free seeded table')
      const item = initial.menu.find(m => m.id === 'dosa')
      if (!item) throw Error('Seeded dosa is missing')
      await page.getByRole('button', { name: new RegExp(table.name + '.*Available') }).click()
      await page.getByRole('button', { name: 'Open table' }).click()
      await page.getByRole('button', { name: 'Add ' + item.name, exact: true }).click()
      await page.getByRole('button', { name: 'Review order', exact: true }).click()
      expect((await state(kitchen)).orders.filter(o => o.tableId === table.id)).toHaveLength(0)

      const path = '**/api/tables/' + table.id + '/orders'
      if (loseResponse) {
        // Commit the request to the real Worker and drop only its response.
        await page.route(path, async route => {
          const result = await route.fetch()
          expect(result.ok()).toBeTruthy()
          await route.abort('connectionreset')
        }, { times: 1 })
      }
      await page.getByRole('button', { name: 'Confirm and send to kitchen' }).click()
      if (loseResponse) {
        await expect(page.getByRole('alert')).toContainText('acknowledgement unavailable')
        await expect(page.getByText('Order confirmed and sent to the kitchen.')).toHaveCount(0)
        await page.reload()
        await page.getByRole('button', { name: new RegExp(table.name + '.*Occupied') }).click()
        await page.getByRole('button', { name: 'Retry confirmation' }).click()
      }
      await expect(page.getByText('Order confirmed and sent to the kitchen.')).toBeVisible()
      expect((await state(kitchen)).orders.filter(o => o.tableId === table.id)).toHaveLength(1)
      const ticket = kitchen.getByRole('article').filter({ has: kitchen.getByRole('heading', { name: table.name, exact: true }) })
      await expect(ticket).toContainText(item.name)
      await ticket.getByRole('button', { name: 'Start preparing' }).click()
      await ticket.getByRole('button', { name: 'Mark ready' }).click()
      await expect(ticket.getByText('ready', { exact: true })).toBeVisible()
      await kitchen.reload()
      await expect(ticket).toContainText('ready')
      await cashier.locator('.panel > button.row-btn').filter({ hasText: table.name }).click()
      await cashier.getByRole('button', { name: 'Review checkout' }).click()
      await cashier.getByRole('button', { name: 'Confirm checkout' }).click()
      const receipt = cashier.getByRole('article').filter({ has: cashier.getByRole('button', { name: 'Print receipt' }) })
      await expect(receipt).toContainText(table.name)
      await expect(receipt).toContainText(item.name)
      await expect(receipt.locator('.total strong')).toHaveText(new Intl.NumberFormat('en-IN', {
        style: 'currency', currency: 'INR', minimumFractionDigits: item.pricePaise % 100 ? 2 : 0,
      }).format(item.pricePaise / 100))
      expect((await state(cashier)).tables.find(t => t.id === table.id)?.sessionId).toBeNull()
    } finally {
      await Promise.all([kitchen.close(), cashier.close()])
    }
  })
}
