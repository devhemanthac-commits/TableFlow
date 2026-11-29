import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { staffSql } from './staff-sql.mjs';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const path of ['../migrations/0001_auth.sql', '../migrations/0002_domain.sql', '../seed.sql']) {
    db.exec(readFileSync(new URL(path, import.meta.url), 'utf8'));
  }
  return db;
}
const staff = {id:'staff-1',name:"Sam D'Souza",email:'Waiter@Example.com',role:'waiter',restaurantId:'r1'};
test('staff seed replay preserves the original password, restaurant and role', () => {
  const db = database();
  db.exec(staffSql(staff, 'initial-hash', true));
  db.exec(staffSql({...staff, role: 'manager', restaurantId: 'r2'}, 'different-hash', true));
  assert.deepEqual({...db.prepare('SELECT name,email,password,role,restaurantId FROM "user" JOIN account ON "user".id=account.userId JOIN staff ON "user".id=staff.userId').get()},
    {name: staff.name, email: staff.email.toLowerCase(), password:'initial-hash', role:'waiter', restaurantId:'r1'});
  db.close();
});
test('provisioning rejects duplicate emails, absent restaurants and unknown roles', () => {
  const db = database();
  db.exec(staffSql(staff, 'existing-hash'));
  assert.throws(() => db.exec(staffSql({...staff, id:'staff-2'}, 'other-hash')), /UNIQUE/);
  assert.throws(() => db.prepare("UPDATE staff SET restaurantId='missing'").run(), /FOREIGN KEY/);
  assert.throws(() => db.prepare("UPDATE staff SET role='other'").run(), /CHECK/);
  db.close();
});
test('deleting an identity also removes credential, membership and session rows', () => {
  const db = database();
  db.exec(staffSql(staff, 'existing-hash'));
  db.prepare('INSERT INTO session(id,userId,token,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?)')
    .run('example',staff.id,'test-token','tomorrow','now','now');
  db.prepare('DELETE FROM "user" WHERE id=?').run(staff.id);
  for (const table of ['staff','account','session']) assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n, 0);
  db.close();
});
