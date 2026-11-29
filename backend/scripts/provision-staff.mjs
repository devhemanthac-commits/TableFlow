import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { staffSql } from './staff-sql.mjs';

const [config, restaurantId, role, email, name] = process.argv.slice(2);
const password = process.env.TABLEFLOW_STAFF_PASSWORD;
delete process.env.TABLEFLOW_STAFF_PASSWORD;
if (!config || !restaurantId || !name || !z.email().safeParse(email).success ||
    !password || password.length < 14 || password.length > 128) {
  throw Error('Supply config, restaurant ID, role, email, name and a 14–128 character TABLEFLOW_STAFF_PASSWORD');
}
const sql = staffSql({ id: randomUUID(), restaurantId, role, email, name }, await hashPassword(password));
const dir = await mkdtemp(join(tmpdir(), 'tableflow-staff-'));
try {
  const file = join(dir, 'staff.sql');
  await writeFile(file, sql, { mode: 0o600, flag: 'wx' });
  const cli = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'd1', 'execute', 'DB', '--remote', '--yes', '--config', config, '--file', file], {
    stdio: 'ignore', env: { ...process.env, WRANGLER_LOG: 'error' },
  });
  if (result.status !== 0) throw Error('Staff import failed. Verify restaurant ID, unique email, D1 binding and token permissions.');
  console.log('Staff account created.');
} finally {
  await rm(dir, { recursive: true, force: true });
}
