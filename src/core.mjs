// Portable, deterministic monitoring core. Evidence is untrusted data.
export const BOT = 'ContentCurrency';
const fail = code => { throw new Error(code); };
export const normalizeText = value => String(value).normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
export async function digest(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), x=>x.toString(16).padStart(2,'0')).join('');
}
export function checkedUrl(value) {
  let u; try { u=new URL(value); } catch { fail('INVALID_URL'); }
  if(u.protocol!=='https:' || u.username || u.password || u.port || u.hash || u.href.length>2048 ||
     !/^([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(u.hostname) || /\.(localhost|internal|local|invalid|test|onion|lan|home|arpa)$/i.test(u.hostname)) fail('UNSAFE_URL');
  for(const key of u.searchParams.keys()) if(/token|signature|credential|password|secret|access.key|api.key|^key$|^sig$|^auth$|^code$|^x-amz/i.test(key)) fail('SENSITIVE_URL');
  return u;
}
export function validateSources(input) {
  if(!Array.isArray(input)||input.length>5000)fail('INVALID_SOURCE_LIST');
  const ids=new Set(), urls=new Set();
  return input.map(s=>{
    if(!s||typeof s!=='object'||Array.isArray(s)||!Object.keys(s).every(k=>['id','url','type','enabled','risk','intervalDays','maxBytes','selector','pointer','expectedTerms','assets'].includes(k)))fail('INVALID_SOURCE');
    if(typeof s.id!=='string'||!/^[a-z0-9][a-z0-9_.:-]{1,95}$/.test(s.id)||ids.has(s.id))fail('INVALID_OR_DUPLICATE_ID');
    const url=checkedUrl(s.url).href;
    if(urls.has(url))fail('DUPLICATE_SOURCE_URL');
    ids.add(s.id);urls.add(url);
    if(!['html','json','pdf'].includes(s.type)||typeof s.enabled!=='boolean'||!['low','medium','high','critical'].includes(s.risk))fail('INVALID_SOURCE_POLICY');
    if(!Number.isInteger(s.intervalDays)||s.intervalDays<1||s.intervalDays>365)fail('INVALID_INTERVAL');
    const maxBytes=s.maxBytes??2000000;
    if(!Number.isInteger(maxBytes)||maxBytes<1||maxBytes>6000000)fail('INVALID_SIZE_LIMIT');
    const selector=s.selector??'main',pointer=s.pointer??'';
    if(typeof selector!=='string'||!selector.trim()||selector.length>256||typeof pointer!=='string'||pointer.length>512||(pointer&&!pointer.startsWith('/')))fail('INVALID_EXTRACTION_RECIPE');
    const expectedTerms=s.expectedTerms??[];
    if(!Array.isArray(expectedTerms)||expectedTerms.length>12||!expectedTerms.every(x=>typeof x==='string'&&x.trim()&&x.length<=200))fail('INVALID_EXPECTED_TERMS');
    if(!Array.isArray(s.assets)||s.assets.length>500||!s.assets.every(a=>a&&Object.keys(a).every(k=>['id','url'].includes(k))&&typeof a.id==='string'&&/^[a-zA-Z0-9_.:-]{1,120}$/.test(a.id)))fail('INVALID_ASSETS');
    const assets=s.assets.map(a=>({id:a.id,...(a.url?{url:checkedUrl(a.url).href}:{})}));
    if(new Set(assets.map(a=>a.id)).size!==assets.length)fail('DUPLICATE_ASSET');
    return {...s,url,maxBytes,selector,pointer,expectedTerms,assets};
  });
}
export async function recipeHash(s) {
  // A schedule or affected-page edit is not an extraction change.
  return digest(JSON.stringify({version:1,url:s.url,type:s.type,selector:s.selector,pointer:s.pointer,expectedTerms:s.expectedTerms,maxBytes:s.maxBytes}));
}
export function readRobots(text) {
  const groups=[];let group;
  for(const line of text.split(/\r?\n/)){
    const clean=line.split('#')[0],i=clean.indexOf(':');if(i<0)continue;
    const key=clean.slice(0,i).trim().toLowerCase(),value=clean.slice(i+1).trim();
    if(key==='user-agent'){
      if(!group||group.started){group={agents:[],rules:[],delay:0,started:false};groups.push(group);}
      group.agents.push(value.toLowerCase());
    }else if(group&&['allow','disallow','crawl-delay'].includes(key)){
      group.started=true;
      if(key==='crawl-delay'){group.delay=Math.max(group.delay,Number(value)||0);continue;}
      if(value){if(value.length>2048||group.rules.length>=5000)fail('ROBOTS_LIMIT_REVIEW');group.rules.push([key,value]);}
    }
  }
  const scored=groups.map(g=>({g,n:Math.max(-1,...g.agents.map(a=>a==='*'?0:a&&BOT.toLowerCase().includes(a)?a.length:-1))}));
  const best=Math.max(-1,...scored.map(x=>x.n)),selected=scored.filter(x=>x.n>=0&&x.n===best).map(x=>x.g);
  return {rules:selected.flatMap(g=>g.rules),delay:Math.max(0,...selected.map(g=>g.delay))};
}
// Match wildcard rules with bounded literal searches, avoiding regex backtracking.
function octets(value){return value.replace(/[^\x00-\x7f]/gu,c=>encodeURIComponent(c)).replace(/%[0-9a-f]{2}/gi,p=>{const c=String.fromCharCode(parseInt(p.slice(1),16));return /[A-Za-z0-9_.~-]/.test(c)?c:p.toUpperCase();});}
function ruleMatches(pattern,path,anchored){
  const parts=pattern.split('*');
  if(parts.length===1)return anchored?path===pattern:path.startsWith(pattern);
  if(!path.startsWith(parts[0]))return false;
  let pos=parts[0].length,end=path.length;
  if(anchored&&parts.at(-1)){if(!path.endsWith(parts.at(-1)))return false;end-=parts.at(-1).length;}
  const limit=anchored?parts.length-1:parts.length;
  for(let i=1;i<limit;i++){if(!parts[i])continue;const at=path.indexOf(parts[i],pos);if(at<0||at+parts[i].length>end)return false;pos=at+parts[i].length;}
  return pos<=end;
}
export function robotsAllows(policy,url){
  const u=new URL(url),path=octets(u.pathname+u.search);let best=-1,allowed=true;
  for(const [kind,value] of policy.rules){
    const anchored=value.endsWith('$'),pattern=octets(anchored?value.slice(0,-1):value);
    const score=pattern.replaceAll('*','').replace(/%[0-9A-F]{2}/g,'x').length;
    if(ruleMatches(pattern,path,anchored)&&(score>best||score===best&&kind==='allow')){best=score;allowed=kind==='allow';}
  }return allowed;
}
async function boundedBody(response,maxBytes,allowEmpty=false){
  if(Number(response.headers.get('content-length')||0)>maxBytes){await response.body?.cancel();fail('SIZE_LIMIT_REVIEW');}
  if(!response.body){if(allowEmpty)return new Uint8Array();fail('EMPTY_BODY');}
  const reader=response.body.getReader(),parts=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes)fail('SIZE_LIMIT_REVIEW');parts.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  if(!total&&!allowEmpty)fail('EMPTY_BODY');
  const bytes=new Uint8Array(total);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}return bytes;
}
async function fetchOrigin(url,{fetcher,maxBytes,allowEmpty=false,policy=null}){
  const origin=checkedUrl(url).origin;
  for(let hop=0;hop<=3;hop++){
    if(policy&&!robotsAllows(policy,url))fail('ROBOTS_DISALLOWED');
    let r;
    try{r=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(12000),headers:{'User-Agent':BOT+'/0.1','Accept':'*/*'}});}catch{fail('NETWORK_OR_TIMEOUT');}
    if([301,302,303,307,308].includes(r.status)){
      const location=r.headers.get('location');await r.body?.cancel();if(!location)fail('REDIRECT_REVIEW');
      let next;try{next=checkedUrl(new URL(location,url).href);}catch{fail('REDIRECT_REVIEW');}
      if(next.origin!==origin||hop===3||next.href===url)fail('REDIRECT_REVIEW');
      url=next.href;continue;
    }
    if(r.status!==200){await r.body?.cancel();return {status:r.status,finalUrl:url};}
    return {status:200,finalUrl:url,mime:(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),bytes:await boundedBody(r,maxBytes,allowEmpty)};
  }fail('REDIRECT_REVIEW');
}
export async function retrieve(s,{fetcher=fetch}={}){
  const origin=checkedUrl(s.url).origin;
  const robots=await fetchOrigin(origin+'/robots.txt',{fetcher,maxBytes:512000,allowEmpty:true});
  let policy={rules:[],delay:0};
  if(robots.status===200){
    const text=new TextDecoder().decode(robots.bytes);
    if(/html/i.test(robots.mime)||/^\s*(?:<!doctype html|<html)/i.test(text))fail('ROBOTS_UNAVAILABLE');
    policy=readRobots(text);
  }else if(![404,410].includes(robots.status))fail('ROBOTS_HTTP_'+robots.status);
  if(policy.delay>0)fail('PUBLISHER_DELAY_REVIEW'); // Explicit conservative opt-out, not a bypass.
  const r=await fetchOrigin(s.url,{fetcher,maxBytes:s.maxBytes,policy});
  if(r.status!==200)fail('HTTP_'+r.status);
  if(new URL(s.url).pathname!=='/'&&new URL(r.finalUrl).pathname==='/')fail('REDIRECT_TO_HOME_REVIEW');
  return r;
}
function stableJson(value){
  if(typeof value==='number'&&!Number.isFinite(value))fail('INVALID_JSON_NUMBER');
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
  return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stableJson(value[k])).join(',')+'}';
}
function atPointer(value,pointer){
  if(!pointer)return value;
  for(const raw of pointer.slice(1).split('/')){const key=raw.replace(/~1/g,'/').replace(/~0/g,'~');if(value===null||typeof value!=='object'||!Object.hasOwn(value,key))fail('JSON_POINTER_MISSING');value=value[key];}return value;
}
export function relevantLink(raw,base){
  if(!raw||!raw.trim()||raw.trim().startsWith('#'))return null;
  try{const u=new URL(raw.replace(/&(?:amp|#0*38|#x0*26);/gi,'&'),base);u.hash='';return checkedUrl(u.href).href;}catch{return null;}
}
export function htmlEvidence(text,links,expectedTerms=[]){
  const normalized=normalizeText(text);
  if(!normalized)fail('EMPTY_OR_MISSING_SELECTOR');
  for(const term of expectedTerms)if(!normalized.toLocaleLowerCase('en-AU').includes(normalizeText(term).toLocaleLowerCase('en-AU')))fail('EXPECTED_TERM_ABSENT');
  const unique=[...new Set(links)].sort();if(unique.length>200)fail('LINK_LIMIT_REVIEW');
  return normalized+'\n\nRelevant links:\n'+unique.join('\n');
}
async function extractHtml(r,s,Rewriter){
  if(!Rewriter)fail('HTML_REWRITER_UNAVAILABLE');
  const chunks=[],links=new Set();let depth=0,title='';
  const clean=new Rewriter();for(const tag of ['script','style','noscript','template','nav','header','footer'])clean.on(tag,{element(e){e.remove();}});
  const parser=new Rewriter().on('title',{text(t){title+=t.text;}}).on(s.selector,{element(e){depth++;e.onEndTag(()=>{depth--;});},text(t){chunks.push(t.text);if(t.lastInTextNode)chunks.push(' ');}}).on('a[href]',{element(e){if(depth<1)return;const link=relevantLink(e.getAttribute('href'),r.finalUrl);if(link){links.add(link);if(links.size>200)fail('LINK_LIMIT_REVIEW');}}});
  await parser.transform(clean.transform(new Response(r.bytes,{headers:{'content-type':'text/html'}}))).arrayBuffer();
  if(/just a moment|access denied|verify you are human|page not found|404 not found|attention required|robot check/i.test(title))fail('CONTENT_NEEDS_REVIEW');
  return htmlEvidence(chunks.join(''),links,s.expectedTerms);
}
export async function fingerprint(r,s,{Rewriter=globalThis.HTMLRewriter}={}){
  const rawHash=await digest(r.bytes);let text=null;
  if(s.type==='pdf'){
    if(r.mime!=='application/pdf'||new TextDecoder().decode(r.bytes.slice(0,5))!=='%PDF-')fail('FORMAT_REVIEW');
  }else if(s.type==='json'){
    if(!['application/json','text/json'].includes(r.mime))fail('FORMAT_REVIEW');
    let obj;try{obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(r.bytes));}catch{fail('INVALID_JSON');}
    text=stableJson(atPointer(obj,s.pointer));
    for(const term of s.expectedTerms)if(!text.includes(term))fail('EXPECTED_TERM_ABSENT');
  }else{
    if(!['text/html','application/xhtml+xml'].includes(r.mime))fail('FORMAT_REVIEW');
    text=await extractHtml(r,s,Rewriter);
  }
  return {rawHash,contentHash:text===null?rawHash:await digest(text),finalUrl:r.finalUrl};
}
export function classify(previous,current,recipe,type){
  if(!previous?.good_hash)return 'BASELINE_UNASSESSED';
  if((previous.good_recipe_hash??previous.recipe_hash)!==recipe)return 'RECIPE_CHANGED_REVALIDATE';
  if(previous.good_hash!==current.contentHash)return type==='pdf'?'DOCUMENT_CHANGED':'CONTENT_CHANGED';
  if(previous.final_url!==current.finalUrl)return 'REDIRECT_CHANGED';
  return previous.raw_hash===current.rawHash?'UNCHANGED':'RAW_CHANGED_RELEVANT_STABLE';
}
export const requiresReview=status=>!['UNCHANGED','RAW_CHANGED_RELEVANT_STABLE'].includes(status);
