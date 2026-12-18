export type Dataset = 'DEMO' | 'LIVE'
export type Severity = 'green' | 'yellow' | 'red' | 'inactive'
export interface Account { username:string; role:'admin'|'direktur'; csrf:string; vapidPublicKey?:string }
export interface Summary { status:Severity; personnel:number; active:number; updated_at:number; now:number; summary:string; priority:string; poll_seconds:number }
export interface Worker { id:string; name:string; position:string }
export interface Site { id:string; name:string; kind:'yard'|'mess'|'office'|'restricted'; latitude:number; longitude:number; radius:number }
export interface Schedule {worker_id:string;yard_id:string;mess_id:string;track_start:number;work_start:number;work_end:number;depart_by:number;tolerance:number;days:number[];exempt:boolean;static_activity:boolean;break_start?:number;break_end?:number;exempt_date?:string}
export interface Point {latitude:number;longitude:number;timestamp:number;speed:number;accuracy:number}
export interface MonitoringWorker extends Worker {status:Severity;phase:string;site_id?:string;points:Point[]}
export interface Anomaly {id:string;worker_id:string;code:string;severity:Severity;reason:string;recommendation:string;since:number;ack_at?:number;resolved_at?:number}
export interface Notice {id:string;kind?:string;level?:Severity;title:string;body:string;url?:string;created_at:number;delivery?:string}
export interface Historical {status:Severity;at:number;summary:string}
export interface Detail {workers:MonitoringWorker[];sites:Site[];anomalies:Anomaly[];notifications:Notice[];history:Historical[]}
export interface Sim {state:'running'|'paused'|'stopped';now:number;interval_minutes:number;probability:number;seed:number}
export interface Audit {actor:string;action:string;at:number}
export const labels:Record<Severity,string>={green:'Normal',yellow:'Perhatian',red:'Kritis',inactive:'Tidak aktif'}
export const siteKinds={yard:'Yard',mess:'Mess',office:'Kantor',restricted:'Terbatas'}
export const formatDate=(ms:number|undefined,day=true) => !ms ? '—' : new Intl.DateTimeFormat('id-ID',{...(day ? {day:'2-digit' as const,month:'short' as const} : {}),hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta',hourCycle:'h23'}).format(ms)+' WIB'
export const wibInput=(ms:number)=>new Date(ms+7*3600000).toISOString().slice(0,16)
export const wibEpoch=(date:string)=>Date.parse(date+':00+07:00')
export const toTime=(minutes:number)=> String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0')
export const minutes=(value:string)=> {const [h,m]=value.split(':').map(Number);return h*60+m}
export const scenarioNames:Record<string,string>={normal:'Semua pekerja normal',not_departed:'Belum berangkat dari mess',late_risk:'Risiko terlambat',late:'Terlambat aktual',outside:'Keluar yard',idle:'Diam terlalu lama',wrong_yard:'Salah lokasi penugasan',signal_loss:'GPS kehilangan sinyal',jump:'Perpindahan GPS tidak wajar',recovery:'Kembali normal',custom:'Input khusus'}
export type Call=<T>(path:string,body?:unknown, signal?:AbortSignal)=>Promise<T>
export class ApiError extends Error {constructor(message:string,public status:number){super(message);this.name='ApiError'}}
export async function request<T>(path:string,dataset:Dataset,csrf:string,body?:unknown,signal?:AbortSignal):Promise<T>{
 const url=new URL('/api/'+path,location.origin);url.searchParams.set('dataset',dataset)
 const res=await fetch(url,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body),signal})
 const data=await res.json().catch(()=>({}))
 if(!res.ok){if(res.status===401 && path!=='login' && path!=='me')window.dispatchEvent(new Event('sentra:expired'));throw new ApiError(typeof data.error==='string'?data.error:'Permintaan gagal ('+res.status+').',res.status)}
 return data as T
}
