import {writeFileSync} from 'node:fs';
const {APP_ENV,APP_ORIGIN,D1_DATABASE_ID,AI_ENABLED='false',GEMINI_MODEL='gemini-3.1-flash-lite'}=process.env;
if (!['staging','production'].includes(APP_ENV) || !APP_ORIGIN?.startsWith('https://') ||
    new URL(APP_ORIGIN).origin !== APP_ORIGIN || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(D1_DATABASE_ID ?? '') ||
    D1_DATABASE_ID==='00000000-0000-0000-0000-000000000001') {
  throw Error('Set APP_ENV to staging or production, APP_ORIGIN to a public HTTPS origin and D1_DATABASE_ID to the remote UUID');
}
const host=new URL(APP_ORIGIN).hostname;
writeFileSync('wrangler.remote.json',JSON.stringify({
  name:'tableflow-'+APP_ENV,main:'src/index.ts',compatibility_date:'2026-04-01',compatibility_flags:['nodejs_compat'],
  workers_dev:false,preview_urls:false,routes:[{pattern:host+'/api/*',zone_name:process.env.CLOUDFLARE_ZONE_NAME || host}],
  vars:{APP_ENV,APP_ORIGIN,AI_ENABLED,GEMINI_MODEL},
  d1_databases:[{binding:'DB',database_name:'tableflow-'+APP_ENV,database_id:D1_DATABASE_ID,migrations_dir:'migrations'}]
},null,2)+'\n');
