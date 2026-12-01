import assert from 'node:assert/strict';
import {LocalD1,source,fetchFee,clock} from './fixture.mjs';
import {runSlice,report} from '../src/monitor.mjs';

// In-memory website simulation. All URLs and fees are synthetic.
const db=new LocalD1(),sources=[source()];
let siteFee=100;
const renderSite=()=>({
  guide:`Daily fee: $${siteFee}`,
  calculator:`Seven-day cost: $${siteFee*7}`
});
try{
  const before=renderSite();
  console.log('Published website (synthetic):',before);
  const expected=['BASELINE_UNASSESSED','UNCHANGED','CONTENT_CHANGED'];
  for(const [i,[day,value]] of [[1,100],[8,100],[15,110]].entries()){
    const r=await runSlice(db,sources,{clock:clock(day),fetcher:fetchFee(value)});
    assert.equal(r.checked,1);
    assert.equal(r.results[0].status,expected[i]);
    console.log(`Check ${i+1}: ${r.results[0].status}`);
  }
  const review=await report(db,sources),entry=review.entries[0];
  assert.equal(review.source_count,1);
  assert.equal(entry.asset_count,2);
  assert.equal(entry.last_review_event.status,'CONTENT_CHANGED');
  assert.equal(review.claim_acceptance,'NONE');
  assert.deepEqual(renderSite(),before);
  console.log('One changed source; affected assets:',entry.assets.map(a=>a.id));
  console.log('Website is unchanged until editorial review:',renderSite());

  // Deliberate external editorial action in this demo, not a monitor capability.
  // A real reviewer checks publisher identity, edition, applicability and content.
  const response=await fetchFee(110)(sources[0].url);
  assert.equal(response.status,200);
  const evidence=await response.json();
  assert.equal(evidence.fee,110);
  siteFee=evidence.fee;
  const after=renderSite();
  assert.deepEqual(after,{guide:'Daily fee: $110',calculator:'Seven-day cost: $770'});
  console.log('Simulated verified editorial update:',after);
  console.log('PASS: monitor detected a change without editing the website; separate review updated both outputs.');
  console.log(JSON.stringify(review,null,2));
}finally{db.close();}
