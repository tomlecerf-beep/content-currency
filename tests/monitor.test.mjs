import test from 'node:test';
import assert from 'node:assert/strict';
import {runSlice,report,history} from '../src/monitor.mjs';
import worker from '../src/worker.mjs';
import {LocalD1,source,fetchFee,clock,jsonResponse} from './fixture.mjs';
const setup=t=>{const db=new LocalD1();t.after(()=>db.close());return db;};
test('baseline, unchanged, changed, failure and preserved last-good evidence',async t=>{
  const db=setup(t),src=[source()];const run=(day,fetcher)=>runSlice(db,src,{clock:clock(day),fetcher});
  assert.equal((await run(1,fetchFee(10))).results[0].status,'BASELINE_UNASSESSED');
  assert.equal((await run(2,fetchFee(99))).checked,0);
  assert.equal((await run(8,fetchFee(10))).results[0].status,'UNCHANGED');
  assert.equal((await run(15,fetchFee(20))).results[0].status,'CONTENT_CHANGED');
  const before=(await report(db,src)).entries[0];assert.equal(before.asset_count,2);assert.equal(before.last_review_event.status,'CONTENT_CHANGED');
  const missing=async url=>url.endsWith('robots.txt')?new Response('',{status:404}):new Response('',{status:404});
  assert.equal((await run(22,missing)).results[0].status,'HTTP_404');
  const after=(await report(db,src)).entries[0];assert.equal(after.latest.good_hash,before.latest.good_hash);assert.equal(after.latest.last_good_at,before.latest.last_good_at);
  assert.equal((await run(29,missing)).results[0].needs_review,false);assert.equal((await history(db,src[0].id)).length,5);
});
test('failed new recipe does not overwrite good baseline or force continuous retries',async t=>{
  const db=setup(t),old=[source()],next=[source({pointer:'/newFee'})];await runSlice(db,old,{clock:clock(1),fetcher:fetchFee(10)});
  const first=await runSlice(db,next,{clock:clock(2),fetcher:fetchFee(10)});assert.equal(first.results[0].status,'JSON_POINTER_MISSING');
  assert.equal((await runSlice(db,next,{clock:clock(3),fetcher:fetchFee(10)})).checked,0);
  const r=await runSlice(db,next,{clock:clock(9),fetcher:async u=>u.endsWith('/robots.txt')?new Response('',{status:404}):jsonResponse({newFee:10})});assert.equal(r.results[0].status,'RECIPE_CHANGED_REVALIDATE');
});
test('bounded slice selects at most four distinct publishers',async t=>{
  const db=setup(t),src=Array.from({length:10},(_,i)=>source({id:'source-'+i,url:'https://p'+(i<3?0:i)+'.example.org/'+i+'.json'}));const r=await runSlice(db,src,{clock:clock(1),fetcher:fetchFee(10)});assert.equal(r.checked,4);assert.equal(r.due_candidates,10);assert.equal(new Set(r.results.map(x=>new URL(src.find(s=>s.id===x.id).url).origin)).size,4);
});
test('disabled, empty and overlapping slices do not fetch',async t=>{
  const db=setup(t);const fetcher=async()=>{throw Error('Must not fetch');};assert.equal((await runSlice(db,[],{fetcher})).status,'NO_ENABLED_SOURCES');assert.equal((await runSlice(db,[source({enabled:false})],{fetcher})).checked,0);
  db.db.prepare('UPDATE monitor_lock SET token=?,expires=? WHERE id=1').run('another-worker',clock(2)().getTime());assert.equal((await runSlice(db,[source()],{clock:clock(1),fetcher})).status,'BUSY');
});
test('expired lease does not advance state or history',async t=>{
  const db=setup(t);let calls=0;const c=()=>new Date(clock(1)().getTime()+(calls++?601000:0));const r=await runSlice(db,[source()],{clock:c,fetcher:fetchFee(10)});assert.equal(r.status,'LEASE_LOST');assert.equal((await history(db,source().id)).length,0);
});
test('report retains historical review event without treating it as a currently open case',async t=>{
  const db=setup(t),src=[source()];await runSlice(db,src,{clock:clock(1),fetcher:fetchFee(10)});await runSlice(db,src,{clock:clock(8),fetcher:fetchFee(10)});const r=await report(db,src);assert.equal(r.entries[0].latest.status,'UNCHANGED');assert.equal(r.entries[0].last_review_event.status,'BASELINE_UNASSESSED');assert.equal(r.claim_acceptance,'NONE');
});
test('report endpoint fails closed and rejects all writes',async t=>{
  const db=setup(t),token='x'.repeat(40),env={DB:db,REPORT_TOKEN:token};const req=(path,options={})=>new Request('https://monitor.example.org'+path,options);
  assert.equal((await worker.fetch(req('/report'),env)).status,401);
  assert.equal((await worker.fetch(req('/report',{headers:{authorization:'Bearer '+token}}),{DB:db})).status,401);
  const auth={authorization:'Bearer '+token};assert.equal((await worker.fetch(req('/report',{method:'POST',headers:auth}),env)).status,405);
  const r=await worker.fetch(req('/report',{headers:auth}),env);assert.equal(r.status,200);assert.equal((await r.json()).claim_acceptance,'NONE');
});
test('a newly configured source does not inherit the old recipe status as current',async t=>{
  const db=setup(t);await runSlice(db,[source()],{clock:clock(1),fetcher:fetchFee(10)});const r=await report(db,[source({pointer:'/newFee'})]);assert.equal(r.totals.PENDING_REVALIDATION,1);assert.equal(r.entries[0].configuration_pending,true);assert.equal(r.entries[0].latest.status,'BASELINE_UNASSESSED');
});
