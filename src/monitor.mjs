import {validateSources,recipeHash,retrieve,fingerprint,classify,requiresReview} from './core.mjs';
const sql=(db,q,...args)=>db.prepare(q).bind(...args);
const stableError=e=>/^[A-Z][A-Z0-9_]{1,70}$/.test(e?.message??'')?e.message:'CHECK_FAILED';
const LIMIT=4;
const RISK={critical:0,high:1,medium:2,low:3};
export async function runSlice(db,input,{fetcher=fetch,Rewriter=globalThis.HTMLRewriter,clock=()=>new Date()}={}){
  const sources=validateSources(input).filter(s=>s.enabled);if(!sources.length)return {checked:0,status:'NO_ENABLED_SOURCES'};
  const token=crypto.randomUUID(),now=clock(),nowMs=now.getTime();
  const lock=await sql(db,'UPDATE monitor_lock SET token=?,expires=? WHERE id=1 AND expires<=? RETURNING id',token,nowMs+600000,nowMs).first();
  if(!lock)return {checked:0,status:'BUSY'};
  try{
    const states=(await sql(db,'SELECT * FROM source_state').all()).results,byId=new Map(states.map(s=>[s.source_id,s]));
    const candidates=[];
    for(const s of sources){const recipe=await recipeHash(s),previous=byId.get(s.id);if(!previous||previous.recipe_hash!==recipe||previous.due_at<=now.toISOString())candidates.push({s,recipe,previous});}
    candidates.sort((a,b)=>(a.previous?.due_at??'').localeCompare(b.previous?.due_at??'')||RISK[a.s.risk]-RISK[b.s.risk]||a.s.id.localeCompare(b.s.id));
    const selected=[],origins=new Set();for(const c of candidates){const origin=new URL(c.s.url).origin;if(origins.has(origin))continue;origins.add(origin);selected.push(c);if(selected.length===LIMIT)break;}
    const results=[];
    for(const {s,recipe,previous} of selected){
      let observed=null,status;
      try{observed=await fingerprint(await retrieve(s,{fetcher}),s,{Rewriter});status=classify(previous,observed,recipe,s.type);}catch(e){status=stableError(e);}
      const completed=clock(),checkedAt=completed.toISOString(),due=new Date(completed.getTime()+s.intervalDays*86400000).toISOString();
      // A repeating failure is still recorded, but is not a new review alert.
      const review=observed?requiresReview(status):(!previous||previous.status!==status||previous.recipe_hash!==recipe);
      const guard='EXISTS(SELECT 1 FROM monitor_lock WHERE id=1 AND token=? AND expires>?)';
      const oldGood=previous?.good_hash??null, oldRaw=previous?.raw_hash??null;
      // Separate the latest attempted recipe from the last good one. A failed new recipe
      // neither advances the good baseline nor creates an every-tick retry loop.
      const goodRecipe=observed?recipe:previous?.good_recipe_hash??null;
      const writes=await db.batch([
        sql(db,`INSERT INTO observations(observation_id,source_id,recipe_hash,checked_at,status,prior_hash,observed_hash,final_url,needs_review)
          SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`,crypto.randomUUID(),s.id,recipe,checkedAt,status,oldGood,observed?.contentHash??null,observed?.finalUrl??null,review?1:0,token,completed.getTime()),
        sql(db,`INSERT INTO source_state(source_id,recipe_hash,good_recipe_hash,status,checked_at,due_at,good_hash,raw_hash,final_url,last_good_at)
          SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard}
          ON CONFLICT(source_id) DO UPDATE SET recipe_hash=excluded.recipe_hash,good_recipe_hash=excluded.good_recipe_hash,status=excluded.status,checked_at=excluded.checked_at,due_at=excluded.due_at,good_hash=excluded.good_hash,raw_hash=excluded.raw_hash,final_url=excluded.final_url,last_good_at=excluded.last_good_at`,s.id,recipe,goodRecipe,status,checkedAt,due,observed?.contentHash??oldGood,observed?.rawHash??oldRaw,observed?.finalUrl??previous?.final_url??null,observed?checkedAt:previous?.last_good_at??null,token,completed.getTime())
      ]);
      if(writes[0].meta?.changes!==1||writes[1].meta?.changes!==1)return {status:'LEASE_LOST',checked:results.length,results};
      results.push({id:s.id,status,needs_review:review});
    }
    return {status:'OK',checked:results.length,due_candidates:candidates.length,results};
  }finally{await sql(db,'UPDATE monitor_lock SET token=NULL,expires=0 WHERE id=1 AND token=?',token).run();}
}
export async function report(db,input){
  const sources=validateSources(input);
  const [states,alerts]=await Promise.all([
    sql(db,'SELECT * FROM source_state').all(),
    sql(db,`SELECT source_id,status,checked_at,prior_hash,observed_hash,final_url FROM (SELECT *,row_number() OVER(PARTITION BY source_id ORDER BY checked_at DESC,observation_id DESC) AS pos FROM observations WHERE needs_review=1) WHERE pos=1`).all()
  ]);
  const state=new Map(states.results.map(x=>[x.source_id,x])),alert=new Map(alerts.results.map(x=>[x.source_id,x]));
  const entries=[];
  for(const s of sources){const latest=state.get(s.id)??null,configurationPending=latest!==null&&latest.recipe_hash!==await recipeHash(s);entries.push({id:s.id,url:s.url,enabled:s.enabled,risk:s.risk,asset_count:s.assets.length,assets:s.assets,configuration_pending:configurationPending,latest,last_review_event:alert.get(s.id)??null});}
  const totals={};for(const x of entries){const status=!x.enabled?'DISABLED':x.configuration_pending?'PENDING_REVALIDATION':x.latest?.status??'PENDING';totals[status]=(totals[status]??0)+1;}
  return {source_count:entries.length,totals,entries,claim_acceptance:'NONE',note:'Observations and historical review events are leads, not verified claims or automatic approvals. The last review event is retained even after unchanged checks.'};
}
export async function history(db,id,limit=100){return (await sql(db,'SELECT * FROM observations WHERE source_id=? ORDER BY checked_at DESC,observation_id DESC LIMIT ?',id,limit).all()).results;}
