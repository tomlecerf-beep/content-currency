import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export class LocalD1 {
  constructor(){this.db=new DatabaseSync(':memory:');this.db.exec(readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8'));}
  prepare(q){const s=this.db.prepare(q);let args=[];return {bind(...v){args=v;return this;},async first(){return s.get(...args)||null;},async all(){return {results:s.all(...args)};},run(){return {meta:{changes:Number(s.run(...args).changes)}};}};}
  async batch(stmts){this.db.exec('BEGIN');try{const r=stmts.map(s=>s.run());this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  close(){this.db.close();}
}
export const source=(patch={})=>({id:'public-fees',url:'https://publisher.example.org/fees.json',type:'json',enabled:true,risk:'high',intervalDays:7,pointer:'/fee',assets:[{id:'guide:fees',url:'https://site.example.org/fees/'},{id:'tool:budget',url:'https://site.example.org/budget/'}],...patch});
export const jsonResponse=obj=>new Response(JSON.stringify(obj),{headers:{'content-type':'application/json'}});
export const fetchFee=(fee,extra={})=>async url=>url.endsWith('/robots.txt')?new Response('',{status:404}):jsonResponse({fee,...extra});
export const clock=day=>()=>new Date('2026-01-'+String(day).padStart(2,'0')+'T00:00:00Z');
