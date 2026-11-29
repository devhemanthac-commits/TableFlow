import { describe, expect, it } from 'vitest';

const api = process.env.TEST_API ?? 'http://127.0.0.1:8787';
const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173';
const password = 'TableFlow-Local1!';
const post = (path: string, body: unknown, cookie?: string, requestOrigin = origin) => fetch(api + path, {
  method: 'POST', headers: {
    origin: requestOrigin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}),
  }, body: JSON.stringify(body),
});
const login = (email: string) => post('/api/auth/sign-in/email', { email, password });

describe('staff sessions on local Wrangler', () => {
  it('requires a session and accepts only the configured origin at sign-in', async () => {
    expect((await fetch(api + '/api/state')).status).toBe(401);
    const response = await post('/api/auth/sign-in/email', { email: 'waiter@tableflow.test', password }, undefined, 'https://other.invalid');
    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('accepts only the provisioned identity without public registration or client role assignment', async () => {
    expect((await post('/api/auth/sign-up/email', {})).status).toBe(404);
    expect((await post('/api/auth/sign-in/email', { email: 'waiter@tableflow.test', password, role: 'manager' })).status).toBe(400);
    const response = await post('/api/auth/sign-in/email', { email: 'waiter@tableflow.test', password: 'incorrect' });
    expect(response.ok).toBe(false);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([['waiter', 'r1'], ['waiter2', 'r2']])('loads the assigned restaurant and revokes %s on sign-out', async (loginName, restaurantId) => {
    const email = loginName + '@tableflow.test';
    const response = await login(email);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookies = response.headers.getSetCookie();
    expect(cookies.some(cookie => /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie))).toBe(true);
    const cookie = cookies.map(value => value.split(';')[0]).join('; ');
    const me = await fetch(api + '/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect((await me.json()).user).toMatchObject({ email, role: 'waiter', restaurantId });
    expect((await post('/api/orders/example/status', { status: 'ready' }, cookie)).status).toBe(403);
    expect((await post('/api/auth/sign-out', {}, cookie)).ok).toBe(true);
    expect((await fetch(api + '/api/me', { headers: { cookie } })).status).toBe(401);
  }, 20000);
});
