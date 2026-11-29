import {spawnSync} from 'node:child_process';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hashPassword} from 'better-auth/crypto';
import {devStaffSql} from './staff-sql.mjs';
if (process.env.APP_ENV !== 'development') throw Error('Development only');
const passwordHash = await hashPassword('TableFlow-Local1!');
const sql = [];
for (let i=1;i<=100;i++) {
  const rid = 'load-' + i;
  sql.push(`INSERT OR IGNORE INTO restaurants(id,name) VALUES ('${rid}','Test restaurant ${i}');
    INSERT OR IGNORE INTO dining_tables VALUES ('${rid}','a','A',2),('${rid}','b','B',4);
    INSERT OR IGNORE INTO menu_items(restaurant_id,id,name,category,price_paise) VALUES ('${rid}','chai','Chai','Drinks',3500);`);
  sql.push(devStaffSql({id:rid,name:'Load manager',email:rid+'@tableflow.test',role:'manager',restaurantId:rid},passwordHash));
}
const dir = await mkdtemp(join(tmpdir(),'tableflow-load-'));
try {
  const file = join(dir,'fixtures.sql');
  await writeFile(file,sql.join('\n'),{mode:0o600});
  const run = spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--persist-to','/state/d1','--file',file],{stdio:'ignore'});
  if (run.status !== 0) throw Error('Local fixture import failed');
  console.log('100 local load-test restaurants ready');
} finally { await rm(dir,{recursive:true,force:true}); }
