import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
if (process.env.APP_ENV !== 'development') throw Error('Development startup only');
let secret = process.env.AUTH_SECRET;
if (!secret) {
  const path = '/state/session-secret';
  try { writeFileSync(path, randomBytes(48).toString('base64url'), { flag: 'wx', mode: 0o600 }); }
  catch (err) { if (err.code !== 'EEXIST') throw err; }
  secret = readFileSync(path, 'utf8');
}
if (secret.length < 32) throw Error('AUTH_SECRET must contain at least 32 characters');
const vars = { APP_ENV: 'development', APP_ORIGIN: process.env.APP_ORIGIN, AUTH_SECRET: secret,
  AI_ENABLED: process.env.AI_ENABLED, GEMINI_API_KEY: process.env.GEMINI_API_KEY, GEMINI_MODEL: process.env.GEMINI_MODEL };
for (const value of Object.values(vars)) {
  if (/[\r\n"\\]/.test(value ?? '')) throw Error('Invalid local environment value');
}
writeFileSync('.dev.vars', Object.entries(vars).map(([k,v]) => k + '="' + (v ?? '') + '"').join('\n') + '\n', { mode: 0o600 });
