import sources from './sources.mjs';
import {runSlice,report,history} from './monitor.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body,null,2),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});
function authorised(request,env){const token=env.REPORT_TOKEN,header=request.headers.get('authorization')??'';if(typeof token!=='string'||token.length<32||header.length!==7+token.length||!header.startsWith('Bearer '))return false;let d=0;for(let i=0;i<token.length;i++)d|=header.charCodeAt(i+7)^token.charCodeAt(i);return d===0;}
export default {
  async fetch(request,env){
    if(!authorised(request,env))return json({error:'UNAUTHORISED'},401);
    if(request.method!=='GET')return json({error:'READ_ONLY'},405);
    const url=new URL(request.url);
    try{
      if(url.pathname==='/report')return json(await report(env.DB,sources));
      if(url.pathname==='/history'){
        const id=url.searchParams.get('source');if(!sources.some(s=>s.id===id))return json({error:'UNKNOWN_SOURCE'},404);
        return json({source:id,observations:await history(env.DB,id)});
      }
      return json({error:'NOT_FOUND'},404);
    }catch{return json({error:'REPORT_FAILED'},500);}
  },
  async scheduled(_event,env,ctx){
    if(env.COLLECTION_ENABLED==='true')ctx.waitUntil(runSlice(env.DB,sources).then(r=>{if(r.status==='LEASE_LOST')throw Error('LEASE_LOST');}));
  }
};
