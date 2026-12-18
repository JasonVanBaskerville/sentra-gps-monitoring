import type {PushEnv} from './push'
export interface Env extends PushEnv {DB:D1Database; ASSETS:Fetcher}
export type Dataset='DEMO'|'LIVE'
export type Body=Record<string,unknown>
export class HttpError extends Error {
  constructor(public status:number,message:string){super(message)}
}
export function requireValue(test:unknown,message:string,status=400):asserts test {if(!test) throw new HttpError(status,message)}
export function str(value:unknown,label:string,limit=100){
  requireValue(typeof value==='string'&&value.trim().length>0&&value.length<=limit,'Periksa '+label)
  return value.trim()
}
export function num(v:unknown,min:number,max:number,label:string){
  requireValue(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max,'Periksa '+label)
  return v
}
export function key(value:unknown){const id=str(value,'ID',80);requireValue(/^[\w.-]+$/.test(id),'Format ID tidak valid');return id}
export function query(db:D1Database,sql:string,...args:unknown[]){return db.prepare(sql).bind(...args)}
export function audit(db:D1Database,actor:string,action:string,dataset:Dataset|null){return query(db,'INSERT INTO audit_logs(dataset,actor,action,at) VALUES(?,?,?,?)',dataset,actor,action,Date.now())}
export async function digest(raw:string){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));return hex(bytes)}
export function hex(bytes:ArrayBuffer){return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')}
export async function rateLimit(db:D1Database,id:string,max:number,windowMs:number){
  const now=Date.now(),bucket=Math.floor(now/windowMs)
  const result=await query(db,'INSERT INTO rate_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<? RETURNING count',id+'-'+bucket,(bucket+1)*windowMs,max).first()
  requireValue(result,'Terlalu banyak permintaan. Coba lagi nanti.',429)
}
export function only(body:Body,fields:string[]){requireValue(Object.keys(body).every(k=>fields.includes(k)),'Kolom tidak dikenal')}

