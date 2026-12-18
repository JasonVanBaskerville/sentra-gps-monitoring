import {audit,digest,HttpError,key,num,only,query,rateLimit,requireValue,str,type Body,type Dataset,type Env} from './common'
import {expiredCookie,login,session,type Session} from './auth'
import {catalog,configure,settings} from './model'
import {processEvent,simulator,validatePoint} from './pipeline'
import {scenarioIds,type Scenario,type Overrides} from './scenarios'
import {aggregate,MINUTE,wibDayStart,type Finding,type Point,type Status} from './engine'
import {assistedSummary,summarize} from './summary'
import {drainPush,inbox,notificationStatement,pushConfig,PushError,pushTest,pushDiagnostics,recordPushReceipt,subscribe,unsubscribe} from './push'

type CachedReport={id:string;status:Status;phase:string;findings:Finding[]}
type TrackingPoint=Point & {worker_id:string}
function isPushTestLevel(value:unknown):value is 'green'|'yellow'|'red'{return value==='green'||value==='yellow'||value==='red'}
function isReceiptPhase(value:unknown):value is 'received'|'displayed'|'error'{return value==='received'||value==='displayed'||value==='error'}

function json(data:unknown,status=200,headers:Record<string,string>={}){
  return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}})
}
async function body(r:Request):Promise<Body>{
  requireValue(r.headers.get('content-type')?.split(';')[0]==='application/json','Gunakan application/json',415)
  const reader=r.body?.getReader();requireValue(reader,'Body wajib diisi')
  const parts:Uint8Array[]=[];let size=0
  for(;;){const next=await reader.read();if(next.done)break
    size+=next.value.length
    if(size>16384){await reader.cancel();throw new HttpError(413,'Payload terlalu besar')}
    parts.push(next.value)
  }
  let data:unknown
  try{const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length};data=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new HttpError(400,'JSON tidak valid')}
  requireValue(data&&typeof data==='object'&&!Array.isArray(data),'Objek JSON wajib diisi')
  return data as Body
}
function identity(env:Env,s:Session){return {username:s.username,role:s.role,csrf:s.csrf,vapidPublicKey:pushConfig(env).publicKey}}
async function gps(env:Env,r:Request){
  const b=await body(r)
  only(b,['device_id','worker_id','latitude','longitude','timestamp','speed','accuracy','event_id'])
  const device=key(b.device_id),worker=key(b.worker_id),event=key(b.event_id)
  const auth=r.headers.get('Authorization')||''
  requireValue(auth.startsWith('Bearer ')&&auth.length<600,'Token perangkat diperlukan',401)
  await rateLimit(env.DB,'gps-ip:'+await digest(r.headers.get('CF-Connecting-IP')||'local'),240,MINUTE)
  const known=await query(env.DB,"SELECT id FROM devices WHERE id=? AND token_hash=? AND worker_id=? AND dataset='LIVE'",device,await digest(auth.slice(7)),worker).first()
  requireValue(known,'Identitas perangkat tidak valid',401)
  await rateLimit(env.DB,'gps:'+device,12,MINUTE)
  const timestamp=typeof b.timestamp==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(b.timestamp)?Date.parse(b.timestamp):b.timestamp
  const point={latitude:b.latitude,longitude:b.longitude,timestamp,speed:b.speed,accuracy:b.accuracy} as Point
  validatePoint(point)
  return processEvent(env.DB,'LIVE',{type:'gps',point:{...point,device_id:device,worker_id:worker,event_id:event}})
}
async function snapshot(env:Env,d:Dataset,ctx:ExecutionContext){
  const db=env.DB
  let record=await query(db,'SELECT summary,workers FROM snapshots WHERE dataset=?',d).first<{summary:string;workers:string}>()
  if(!record?.summary||d==='LIVE'&&Date.now()-JSON.parse(record.summary).updated_at>75_000){
    await processEvent(db,d,{type:'refresh'})
    ctx.waitUntil(drainPush(env))
    record=await query(db,'SELECT summary,workers FROM snapshots WHERE dataset=?',d).first()
  }
  return {summary:JSON.parse(record!.summary),workers:JSON.parse(record!.workers) as CachedReport[]}
}
async function pauseForManual(db:D1Database,actor:string){
  const [paused]=await db.batch([query(db,"UPDATE simulation_settings SET state='paused' WHERE id=1 AND state='running'")])
  if(paused.meta.changes)await db.batch([
    query(db,"UPDATE snapshots SET version=version+1 WHERE dataset='DEMO'"),
    audit(db,actor,'Simulator pause otomatis sebelum skenario manual','DEMO')
  ])
  const current=await simulator(db)
  requireValue(current?.state!=='running','Simulator masih berjalan; ulangi skenario manual.',409)
  return paused.meta.changes>0
}
async function read(env:Env,d:Dataset,path:string,s:Session,ctx:ExecutionContext){
  const db=env.DB
  if(path==='me')return identity(env,s)
  if(path==='push/config'){
    const subscribed=await query(db,'SELECT 1 FROM push_subscriptions WHERE user_id=? AND session_id=? LIMIT 1',s.user_id,s.id).first()
    return {...pushConfig(env),subscribed:Boolean(subscribed)}
  }
  if(path==='notifications')return inbox(env,s.user_id,d)
  if(path==='monitoring/history')return (await query(db,'SELECT * FROM status_history WHERE dataset=? ORDER BY rowid DESC LIMIT 100',d).all()).results
  if(path==='monitoring/summary')return (await snapshot(env,d,ctx)).summary
  if(path==='monitoring/detail'){
    const state=await snapshot(env,d,ctx)
    const [c,history,notifications,rows]=await Promise.all([catalog(db,d),query(db,'SELECT * FROM status_history WHERE dataset=? ORDER BY rowid DESC LIMIT 100',d).all(),inbox(env,s.user_id,d),db.batch([
      query(db,'SELECT worker_id,latitude,longitude,timestamp,speed,accuracy FROM (SELECT *,row_number() OVER(PARTITION BY worker_id ORDER BY timestamp DESC) seq FROM tracking_points WHERE dataset=? AND timestamp BETWEEN ? AND ?) WHERE seq<=60 ORDER BY timestamp',d,wibDayStart(state.summary.now),state.summary.now),
      query(db,'SELECT * FROM anomalies WHERE dataset=? ORDER BY (resolved_at IS NULL) DESC,detected_at DESC LIMIT 200',d)])])
    const points=rows[0].results as TrackingPoint[]
    return {workers:state.workers.map(w=>({...w,points:points.filter(p=>p.worker_id===w.id)})),sites:c.sites,history:history.results,notifications,anomalies:rows[1].results}
  }
  requireValue(s.role==='admin','Akses khusus admin',403)
  if(path==='push/diagnostics')return pushDiagnostics(env)
  if(path==='audit')return (await query(db,'SELECT actor,action,at FROM audit_logs WHERE dataset=? OR dataset IS NULL ORDER BY id DESC LIMIT 100',d).all()).results
  if(path==='rules')return settings(db,d)
  if(path==='simulator'){requireValue(d==='DEMO','Simulator hanya untuk DEMO');return simulator(db)}
  if(path==='workers'||path==='sites'||path==='schedules')return (await catalog(db,d))[path]
  throw new HttpError(404,'Endpoint tidak ditemukan')
}
async function write(env:Env,d:Dataset,path:string,s:Session,b:Body){
  const db=env.DB
  if(path==='logout'){
    await unsubscribe(env,s.user_id,s.id)
    await db.batch([query(db,'DELETE FROM sessions WHERE id=?',s.id),audit(db,s.username,'Logout',null)])
    return {ok:true}
  }
  if(path==='push/subscribe')return subscribe(env,s.user_id,s.id,b)
  if(path==='push/test'){
    only(b,['level'])
    const level=b.level??'green'
    requireValue(isPushTestLevel(level),'Status uji notifikasi tidak valid')
    return pushTest(env,s.user_id,s.id,d,level)
  }
  const anomaly=/^anomalies\/([\w-]+)\/(ack|resolve)$/.exec(path)
  if(anomaly){
    const [,id,action]=anomaly
    requireValue(action==='ack'||s.role==='admin','Penyelesaian memerlukan admin',403)
    const now=d==='DEMO'?(await simulator(db)).now:Date.now()
    const resolved=action==='resolve'?await query(db,'SELECT worker_id,code FROM anomalies WHERE dataset=? AND id=? AND resolved_at IS NULL',d,id).first<{worker_id:string;code:string}>():null
    const stmt=action==='ack'?query(db,'UPDATE anomalies SET ack_at=COALESCE(ack_at,?),ack_by=COALESCE(ack_by,?) WHERE dataset=? AND id=?',now,s.username,d,id):query(db,'UPDATE anomalies SET resolved_at=?,resolved_by=?,note=? WHERE dataset=? AND id=? AND resolved_at IS NULL',now,s.username,str(b.note,'catatan penyelesaian',500),d,id)
    const [out]=await db.batch([stmt,query(db,'UPDATE snapshots SET version=version+1 WHERE dataset=?',d),audit(db,s.username,action+' '+id,d)])
    requireValue(out.meta.changes,'Anomali tidak ditemukan atau sudah selesai.',404)
    if(action==='resolve'){
      requireValue(resolved,'Anomali tidak ditemukan atau sudah selesai.',404)
      const current=await query(db,'SELECT summary,workers FROM snapshots WHERE dataset=?',d).first<{summary:string|null;workers:string|null}>()
      requireValue(current?.summary&&current.workers,'Snapshot monitoring belum tersedia.',409)
      const summary=JSON.parse(current.summary) as {status:Status;personnel:number;active:number;updated_at:number;now:number;summary:string;priority:string;poll_seconds:number}
      const workers=JSON.parse(current.workers) as CachedReport[]
      const worker=workers.find(w=>w.id===resolved.worker_id)
      requireValue(worker,'Snapshot personel tidak tersedia.',409)
      worker.findings=worker.findings.filter(f=>f.code!==resolved.code)
      worker.status=worker.findings.some(f=>f.severity==='red')?'red':worker.findings.length?'yellow':worker.phase==='Monitoring tidak aktif'?'inactive':'green'
      if(!worker.findings.length&&worker.status==='green')worker.phase='Ditinjau manusia'
      const findings=workers.flatMap(w=>w.findings)
      const status=aggregate(workers.map(w=>w.status))
      const priority=findings.find(f=>f.severity==='red')||findings[0]
      const message=await assistedSummary(summarize(status),priority?[priority.recommendation]:[])
      const nextSummary={...summary,status,active:findings.length,updated_at:Date.now(),summary:message,priority:priority?.recommendation||(status==='green'?'Tidak perlu tindakan':'Di luar periode tracking')}
      const writes:D1PreparedStatement[]=[]
      if(summary.status!==status){
        const eventKey=crypto.randomUUID()
        writes.push(query(db,'INSERT INTO status_history VALUES(?,?,?,?,?)',eventKey,d,status,now,message))
        if(summary.status!=='inactive'||status!=='inactive')writes.push(notificationStatement(env,{dataset:d,eventKey,level:status,kind:'status',at:now}))
      }
      writes.push(query(db,'UPDATE snapshots SET version=version+1,summary=?,workers=? WHERE dataset=?',JSON.stringify(nextSummary),JSON.stringify(workers),d))
      await db.batch(writes)
    }
    return {ok:true}
  }
  requireValue(s.role==='admin','Akses khusus admin',403)
  if(['rules','workers','sites','schedules'].includes(path)){
    await configure(db,d,path,b,s.username)
    await processEvent(db,d,{type:'refresh'})
    return {ok:true}
  }
  requireValue(path.startsWith('simulator/'),'Endpoint tidak ditemukan',404)
  requireValue(d==='DEMO','Simulator hanya untuk DEMO')
  const command=path.slice(10),clock=(v:unknown)=>num(v,946684800000,4102444800000,'jam simulasi')
  if(command==='manual'){
    const sc=str(b.scenario,'skenario') as Scenario
    requireValue(scenarioIds.includes(sc),'Skenario tidak tersedia')
    const overrides:Overrides={}
    for(const [k,min,max] of [['latitude',-90,90],['longitude',-180,180],['speed',0,3000],['accuracy',0,100000],['stationary_minutes',0,360]] as const)
      if(b[k]!==undefined)overrides[k==='stationary_minutes'?'idle_minutes':k]=num(b[k],min,max,k)
    if(b.duration_minutes!==undefined)overrides.duration_minutes=num(b.duration_minutes,0,360,'duration_minutes')
    for(const k of ['permitted','connected'])requireValue(b[k]===undefined||typeof b[k]==='boolean','Periksa '+k)
    if(typeof b.connected==='boolean')overrides.connected=b.connected
    const autoPaused=await pauseForManual(db,s.username)
    return {...await processEvent(db,d,{type:'manual',worker_id:key(b.worker_id),scenario:sc,now:clock(b.now),overrides,permitted:b.permitted as boolean|undefined,yard_id:b.yard_id===undefined?undefined:key(b.yard_id),actor:s.username}),auto_paused:autoPaused}
  }
  if(command==='reset')return processEvent(db,d,{type:'reset',actor:s.username})
  let statement:D1PreparedStatement
  if(command==='config'){
    only(b,['now','seed','interval_minutes','probability'])
    requireValue(Object.keys(b).length,'Konfigurasi kosong')
    if(b.interval_minutes!==undefined)requireValue([1,2,5,10,15].includes(Number(b.interval_minutes))&&typeof b.interval_minutes==='number','Interval tidak valid')
    if(b.now!==undefined)clock(b.now)
    if(b.seed!==undefined)num(b.seed,0,2147483647,'seed')
    if(b.probability!==undefined)num(b.probability,0,1,'probabilitas')
    statement=query(db,'UPDATE simulation_settings SET '+Object.keys(b).map(k=>k+'=?').join(',')+" WHERE id=1"+(b.now===undefined?'':" AND state='stopped'"),...Object.values(b))
  }else{
    const transitions:Record<string,[string,string[]]>={start:['running',['stopped']],pause:['paused',['running']],resume:['running',['paused']],stop:['stopped',['running','paused']]}
    const t=Object.hasOwn(transitions,command)?transitions[command]:null;requireValue(t,'Perintah tidak dikenal',404)
    statement=query(db,'UPDATE simulation_settings SET state=?,last_tick=? WHERE id=1 AND state IN ('+t[1].map(()=>'?').join(',')+')',t[0],Math.floor(Date.now()/MINUTE),...t[1])
  }
  const [result]=await db.batch([statement,query(db,'UPDATE snapshots SET version=version+1 WHERE dataset=?',d),audit(db,s.username,'Simulator '+command,d)])
  requireValue(result.meta.changes,'Perintah tidak sesuai status simulator.',409)
  if(command==='config'&&b.now!==undefined)await processEvent(db,d,{type:'refresh'})
  return simulator(db)
}
export async function scheduledTick(env:Env,time:number){
  const slot=Math.floor(time/MINUTE)
  const results=await Promise.allSettled([processEvent(env.DB,'LIVE',{type:'tick',slot}),processEvent(env.DB,'DEMO',{type:'tick',slot})])
  await drainPush(env)
  if(slot%60===0){
    const stmts=[query(env.DB,'DELETE FROM sessions WHERE expires<?',time),query(env.DB,'DELETE FROM rate_limits WHERE expires<?',time)]
    for(const d of ['DEMO','LIVE'] as const){
      const rules=await settings(env.DB,d)
      stmts.push(query(env.DB,'DELETE FROM tracking_points WHERE dataset=? AND received_at<?',d,time-rules.retention_days*86400000))
    }
    await env.DB.batch(stmts)
  }
  for(const result of results)if(result.status==='rejected')throw result.reason
}
export default {
  async fetch(r:Request,env:Env,ctx:ExecutionContext){
    const u=new URL(r.url)
    if(!u.pathname.startsWith('/api/'))return env.ASSETS.fetch(r)
    try{
      const path=u.pathname.slice(5),d=u.searchParams.get('dataset')||'DEMO'
      requireValue(d==='DEMO'||d==='LIVE','Dataset tidak valid')
      if(path==='gps/ingest'&&r.method==='POST'){
        const result=await gps(env,r);ctx.waitUntil(drainPush(env));return json(result)
      }
      if(path==='push/receipt'&&r.method==='POST'){
        const b=await body(r)
        only(b,['token','phase','error','device_at'])
        const deviceAt=b.device_at===undefined?null:num(b.device_at,946684800000,4102444800000,'jam perangkat')
        requireValue(deviceAt===null||Number.isSafeInteger(deviceAt),'Jam perangkat tidak valid')
        const token=str(b.token,'token receipt',80)
        requireValue(/^[A-Za-z0-9_-]{43}$/.test(token),'Token receipt tidak valid')
        requireValue(isReceiptPhase(b.phase),'Status receipt tidak valid')
        const error=b.error===undefined?null:str(b.error,'diagnosis service worker',64)
        requireValue(b.phase==='error'||error===null,'Diagnosis hanya boleh diisi saat service worker gagal')
        await rateLimit(env.DB,'push-receipt:'+await digest(r.headers.get('CF-Connecting-IP')||'local'),120,MINUTE)
        return json(await recordPushReceipt(env,token,b.phase,error,deviceAt))
      }
      requireValue(r.method==='GET'||r.method==='POST','Metode tidak didukung',405)
      if(r.method==='POST')requireValue(r.headers.get('Origin')===u.origin,'Origin tidak diizinkan',403)
      if(path==='login'&&r.method==='POST'){const res=await login(env.DB,r,await body(r));return json(identity(env,res.session),200,{'Set-Cookie':res.cookie})}
      const s=await session(env.DB,r);requireValue(s,'Masuk untuk melanjutkan',401)
      if(r.method==='GET')return json(await read(env,d,path,s,ctx))
      requireValue(r.headers.get('X-CSRF-Token')===s.csrf,'Token CSRF tidak valid',403)
      const data=await write(env,d,path,s,await body(r))
      if(path.startsWith('simulator')||path.startsWith('anomalies/')||['push/test','rules','workers','sites','schedules'].includes(path))ctx.waitUntil(drainPush(env))
      return json(data,200,path==='logout'?{'Set-Cookie':expiredCookie}:{})
    }catch(e){
      if(e instanceof HttpError||e instanceof PushError)return json({error:e.message},e.status)
      console.error('SENTRA request failed',e instanceof Error?e.message:'unknown')
      return json({error:'Permintaan gagal diproses di server.'},500)
    }
  },
  scheduled(event:ScheduledController,env:Env,ctx:ExecutionContext){ctx.waitUntil(scheduledTick(env,event.scheduledTime))}
} satisfies ExportedHandler<Env>

