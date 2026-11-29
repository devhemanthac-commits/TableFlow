import http from 'k6/http';
import {check, fail} from 'k6';
import {Rate, Counter} from 'k6/metrics';

export const options = {
  scenarios:{service:{executor:'per-vu-iterations',vus:100,iterations:1,maxDuration:'5m'}},
  thresholds:{http_req_failed:['rate==0'], checks:['rate==1'], consistency_errors:['rate==0'], completed_tables:['count==200']},
  summaryTrendStats:['avg','med','p(95)','p(99)','max']
};
const bad = new Rate('consistency_errors');
const completed = new Counter('completed_tables');
const origin = 'http://localhost:5173';
const params = {headers:{Origin:origin,'Content-Type':'application/json'},timeout:'90s'};
function ok(r) {
  if (!check(r,{'HTTP success':v=>v.status===200})) fail('Unexpected HTTP status '+r.status);
  return r.json();
}
function parallel(paths,bodies) {
  return http.batch(paths.map((path,i)=>['POST',origin+'/api/'+path,JSON.stringify(bodies[i]),params])).map(ok);
}
let sequence = 0;
function key() {
  // Distinct per VU, run, and operation; fixed version and variant for UUID validation.
  return Date.now().toString(16).padStart(12,'0').replace(/(.{8})(.{4})/,'$1-$2')+
    '-4000-8000-'+__VU.toString(16).padStart(4,'0')+(++sequence).toString(16).padStart(8,'0');
}
export default function() {
  const rid='load-'+__VU;
  ok(http.post(origin+'/api/auth/sign-in/email',JSON.stringify({email:rid+'@tableflow.test',password:'TableFlow-Local1!'}),params));
  const snapshot=()=>ok(http.get(origin+'/api/state',params));
  if (snapshot().restaurant.id!==rid) fail('Wrong restaurant');
  const tables=['a','b'];
  const tablePath=action=>tables.map(t=>'tables/'+t+'/'+action);
  const session=parallel(tablePath('open'),tables.map(()=>({requestId:key()})));
  const tickets=session.map((s,i)=>({requestId:key(),sessionId:s.sessionId,confirmed:true,items:[{menuItemId:'chai',quantity:i+1}]}));
  const orders=parallel(tablePath('orders'),tickets);
  parallel(tablePath('orders'),tickets);
  const live=snapshot();
  bad.add(!tables.every((t,i)=>live.orders.filter(o=>o.sessionId===session[i].sessionId && o.tableId===t).length===1));
  for (const status of ['preparing','ready']) parallel(orders.map(o=>'orders/'+o.orderId+'/status'),orders.map(()=>({status})));
  const receipts=parallel(tablePath('checkout'),session.map((s,i)=>({sessionId:s.sessionId,requestId:key(),expectedTotalPaise:(i+1)*3500})));
  const final=snapshot();
  for (let i=0;i<tables.length;i++) {
    const receipt=final.receipts.find(r=>r.id===receipts[i].receiptId);
    const correct=receipt?.totalPaise===(i+1)*3500 && receipt?.tableId===tables[i] && receipt?.sessionId===session[i].sessionId &&
      final.tables.find(t=>t.id===tables[i])?.sessionId===null;
    bad.add(!correct);
    if (correct) completed.add(1);
  }
}
