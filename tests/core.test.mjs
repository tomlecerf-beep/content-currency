import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedUrl,validateSources,readRobots,robotsAllows,retrieve,fingerprint,digest,htmlEvidence,relevantLink,recipeHash,classify} from '../src/core.mjs';
import {source,fetchFee,jsonResponse} from './fixture.mjs';
const cfg=patch=>validateSources([source(patch)])[0];
test('source configuration is operator-only, bounded and unique',()=>{
  for(const url of ['http://example.org/','https://127.0.0.1/','https://x.local/','https://x.example.org/?token=foo','https://u:p@example.org/','https://example.org:444/','https://example.org/#x'])assert.throws(()=>checkedUrl(url));
  assert.throws(()=>validateSources([source(),source({id:'other'})]),/DUPLICATE_SOURCE_URL/);
  assert.throws(()=>cfg({maxBytes:100000000}),/INVALID_SIZE_LIMIT/);
  assert.equal(cfg().assets.length,2);
});
test('robots respects specific group and longest matching rule',()=>{
  const p=readRobots('User-agent: *\nDisallow: /\nUser-agent: ContentCurrency\nDisallow: /private/*\nAllow: /private/public\nDisallow: /*.pdf$');
  assert.equal(robotsAllows(p,'https://example.org/fees'),true);
  assert.equal(robotsAllows(p,'https://example.org/private/foo'),false);
  assert.equal(robotsAllows(p,'https://example.org/private/public'),true);
  assert.equal(robotsAllows(p,'https://example.org/fees.pdf'),false);
});
test('blocked publisher is not fetched',async()=>{
  const calls=[];await assert.rejects(retrieve(cfg(),{fetcher:async u=>{calls.push(u);return new Response('User-agent: *\nDisallow: /',{headers:{'content-type':'text/plain'}});}}),/ROBOTS_DISALLOWED/);assert.equal(calls.length,1);
  await assert.rejects(retrieve(cfg(),{fetcher:async()=>new Response('',{status:403})}),/ROBOTS_HTTP_403/);
});
test('cross-origin redirects are rejected before next fetch',async()=>{
  const calls=[];await assert.rejects(retrieve(cfg(),{fetcher:async u=>{calls.push(u);return u.endsWith('robots.txt')?new Response('',{status:404}):new Response(null,{status:302,headers:{location:'https://other.example.org/private'}});}}),/REDIRECT_REVIEW/);assert.equal(calls.length,2);
});
test('same-origin redirect rechecks robots',async()=>{
  const calls=[];await assert.rejects(retrieve(cfg(),{fetcher:async u=>{calls.push(u);return u.endsWith('robots.txt')?new Response('User-agent: *\nDisallow: /private'):new Response(null,{status:302,headers:{location:'/private/fee'}});}}),/ROBOTS_DISALLOWED/);assert.equal(calls.length,2);
});
test('oversized bodies and unsolicited 304 are not evidence',async()=>{
  await assert.rejects(retrieve(cfg({maxBytes:3}),{fetcher:fetchFee(100)}),/SIZE_LIMIT_REVIEW/);
  await assert.rejects(retrieve(cfg(),{fetcher:async u=>u.endsWith('robots.txt')?new Response('',{status:404}):new Response(null,{status:304})}),/HTTP_304/);
});
test('JSON pointer preserves zero and stable relevant values',async()=>{
  const s=cfg(),a=await fingerprint(await retrieve(s,{fetcher:fetchFee(0)}),s),b=await fingerprint(await retrieve(s,{fetcher:fetchFee(0,{updated:'later'})}),s);
  assert.equal(a.contentHash,await digest('0'));assert.notEqual(a.rawHash,b.rawHash);
  assert.equal(classify({good_hash:a.contentHash,raw_hash:a.rawHash,final_url:a.finalUrl,recipe_hash:'same'},b,'same','json'),'RAW_CHANGED_RELEVANT_STABLE');
});
test('JSON key order is ignored but array order and changed value matter',async()=>{
  const s=cfg({pointer:''});const make=async obj=>fingerprint({bytes:new TextEncoder().encode(JSON.stringify(obj)),mime:'application/json',finalUrl:s.url},s);
  const a=await make({b:[1,2],a:0}),b=await make({a:0,b:[1,2]}),c=await make({a:0,b:[2,1]});assert.equal(a.contentHash,b.contentHash);assert.notEqual(a.contentHash,c.contentHash);
});
test('PDF bytes are hash-only and HTML challenge cannot count as PDF',async()=>{
  const s=cfg({type:'pdf',pointer:''});const r={mime:'application/pdf',bytes:new TextEncoder().encode('%PDF-1.7 demo'),finalUrl:s.url};
  const f=await fingerprint(r,s);assert.equal(f.rawHash,f.contentHash);await assert.rejects(fingerprint({...r,bytes:new TextEncoder().encode('<html>Denied</html>')},s),/FORMAT_REVIEW/);
});
test('HTML evidence changes when a linked edition changes, not on whitespace',async()=>{
  const a=htmlEvidence('Fees\n apply.',['https://example.org/2026.pdf'],['Fees']),b=htmlEvidence('Fees apply.',['https://example.org/2027.pdf'],['Fees']);
  assert.notEqual(await digest(a),await digest(b));assert.equal(a,htmlEvidence('Fees   apply.',['https://example.org/2026.pdf','https://example.org/2026.pdf']));
  assert.equal(relevantLink('/file.pdf?a=1&amp;b=2#page=3','https://example.org/'), 'https://example.org/file.pdf?a=1&b=2');
  assert.equal(relevantLink('javascript:alert(1)','https://example.org/'),null);
  assert.throws(()=>htmlEvidence('Sign in',[],['Fees']),/EXPECTED_TERM_ABSENT/);
});
test('mapping and schedule edits do not invalidate recipe; extraction changes do',async()=>{
  assert.equal(await recipeHash(cfg()),await recipeHash(cfg({intervalDays:30,assets:[]})));assert.notEqual(await recipeHash(cfg()),await recipeHash(cfg({pointer:'/other'})));
});
test('robots rules handle encoded unreserved characters and wildcard-heavy rules without regex backtracking',()=>{
  const p=readRobots('User-agent: *\nDisallow: /%66ees\nDisallow: /x*'+('a*'.repeat(600))+'z$');
  assert.equal(robotsAllows(p,'https://example.org/fees'),false);
  assert.equal(robotsAllows(p,'https://example.org/x'+'a'.repeat(1000)+'b'),true);
  assert.equal(robotsAllows(p,'https://example.org/x'+'a'.repeat(1000)+'z'),false);
});
