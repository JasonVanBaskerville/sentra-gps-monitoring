import {aggregate,evaluate,MINUTE,trackingActive,wibDayStart,type Evaluation,type Finding,type Point,type Status} from './engine'
import {autoPoint,expectedScenarioStatus,scenarioFrame,type Overrides,type Scenario} from './scenarios'
import {audit,HttpError,num,query,requireValue,type Dataset} from './common'
import {catalog,settings,type Person,type Sim} from './model'
import {assistedSummary,summarize} from './summary'
import {notificationStatement} from './push'

type Sample=Point & {worker_id:string;device_id:string;event_id:string}
type Manual={type:'manual';worker_id:string;scenario:Scenario;now:number;overrides:Overrides;permitted?:boolean;yard_id?:string;actor:string}
type Event=Manual|{type:'gps';point:Sample}|{type:'tick';slot:number}|{type:'refresh'}|{type:'reset';actor:string}
type Open=Finding & {id:string;worker_id:string;detected_at:number}
type Report=Person & Evaluation & {site_id:string}
export async function simulator(db:D1Database){return (await db.prepare('SELECT * FROM simulation_settings WHERE id=1').first<Sim>())!}
export function validatePoint(p:Point){
  num(p.latitude,-90,90,'latitude');num(p.longitude,-180,180,'longitude');num(p.speed,0,3000,'speed');num(p.accuracy,0,100000,'accuracy')
  num(p.timestamp,946684800000,4102444800000,'timestamp')
  requireValue(Number.isSafeInteger(p.timestamp),'Timestamp tidak valid')
}
export async function processEvent(db:D1Database,d:Dataset,event:Event){
  const processingStartedAt=Date.now()
  for(let attempt=0;attempt<4;attempt++){
    try{return await apply(db,d,event,processingStartedAt)}catch(e){
      if(!String(e).includes('ok=1'))throw e
    }
  }
  throw new HttpError(409,'Data berubah bersamaan. Ulangi pengiriman.')
}
async function apply(db:D1Database,d:Dataset,event:Event,processingStartedAt:number){
  const snap=(await query(db,'SELECT * FROM snapshots WHERE dataset=?',d).first<{version:number;summary:string|null;workers:string|null}>())!
  const sim=d==='DEMO'?await simulator(db):null
  const real=Date.now()
  const now=event.type==='manual'?event.now:event.type==='reset'?wibDayStart(real)+360*MINUTE:sim?(sim.now+(event.type==='tick'&&sim.state==='running'?sim.interval_minutes*MINUTE:0)):real
  const day=wibDayStart(now), previous=JSON.parse(snap.summary||'null')
  if(event.type==='tick'&&sim&&(sim.state!=='running'||event.slot<=sim.last_tick||event.slot-sim.last_tick<sim.interval_minutes))return {skipped:true}
  const {workers,sites,schedules}=await catalog(db,d)
  if(event.type==='tick'&&!sim&&!workers.length&&previous)return {skipped:true}
  const rules=await settings(db,d)
  const extra=sim&&event.type!=='manual'?(await query(db,'SELECT worker_id,settings FROM demo_overrides WHERE day=?',day).all<{worker_id:string;settings:string}>()).results:[]
  const changes:D1PreparedStatement[]=[]
  const cached=JSON.parse(snap.workers||'[]') as Report[]
  const single=event.type==='gps'&&previous&&wibDayStart(previous.now)===day&&cached.length===workers.length?event.point.worker_id:null
  const [raw,openResult]=await db.batch([
    query(db,'SELECT worker_id,latitude,longitude,timestamp,speed,accuracy FROM tracking_points WHERE dataset=? AND timestamp>=? AND timestamp<=?'+(single?' AND worker_id=?':'')+' ORDER BY timestamp',d,day,now,...(single?[single]:[])),
    query(db,'SELECT * FROM anomalies WHERE dataset=? AND resolved_at IS NULL',d)
  ])
  const history=new Map<string,Point[]>()
  for(const p of raw.results as (Point & {worker_id:string})[]){
    if(!history.has(p.worker_id))history.set(p.worker_id,[])
    history.get(p.worker_id)!.push(p)
  }
  const open=openResult.results as Open[]
  const incoming:Sample[]=[]
  const effective=new Map(schedules.map(s=>{
    const stored=extra.find(o=>o.worker_id===s.worker_id)
    return [s.worker_id,{...s,exempt:s.exempt_date?s.exempt_date===new Date(now+420*MINUTE).toISOString().slice(0,10):s.exempt,...(stored?JSON.parse(stored.settings):{})} as typeof s]
  }))
  if(event.type==='gps'){
    const p=event.point,s=effective.get(p.worker_id)
    validatePoint(p)
    const dup=await query(db,'SELECT 1 FROM tracking_points WHERE dataset=? AND device_id=? AND event_id=?',d,p.device_id,p.event_id).first()
    if(dup)return {duplicate:true}
    if(!s||!trackingActive(p.timestamp,s)||!trackingActive(now,s))return {ignored:true,reason:'Monitoring tidak aktif'}
    requireValue(p.timestamp<=now&&p.timestamp>=now-rules.retention_days*86400000,'Timestamp di luar rentang penerimaan',422)
    incoming.push(p)
  }
  if(event.type==='reset'){
    for(const table of ['tracking_points','anomalies','status_history','notifications'])changes.push(query(db,'DELETE FROM '+table+' WHERE dataset=?',d))
    changes.push(db.prepare('DELETE FROM demo_overrides'),query(db,"UPDATE simulation_settings SET state='stopped',now=?,last_tick=0 WHERE id=1",now),audit(db,event.actor,'Reset simulator DEMO',d))
    history.clear();open.length=0
  }
  if(event.type==='manual'){
    requireValue(sim?.state!=='running','Jeda simulator otomatis sebelum mengirim skenario.',409)
    const all=event.scenario==='normal'
    requireValue(workers.some(w=>w.id===event.worker_id),'Pekerja tidak ditemukan',404)
    changes.push(query(db,'DELETE FROM demo_overrides WHERE day=?',day))
    for(const w of workers){
      const selected=all||w.id===event.worker_id
      const scenario=selected?event.scenario:'normal'
      const schedule=effective.get(w.id)
      requireValue(schedule,'Personel belum memiliki jadwal.')
      const appliesOverrides=event.scenario!=='normal'&&w.id===event.worker_id
      const scheduleOverrides=appliesOverrides?{...(event.yard_id?{yard_id:event.yard_id}:{}),...(event.permitted!==undefined?{exempt:event.permitted}:{})}:{}
      requireValue(!event.yard_id||sites.some(s=>s.id===event.yard_id&&s.kind==='yard'),'Yard tujuan tidak valid')
      Object.assign(schedule,scheduleOverrides)
      if(selected&&Object.keys(scheduleOverrides).length)changes.push(query(db,'INSERT OR REPLACE INTO demo_overrides VALUES(?,?,?)',w.id,day,JSON.stringify(scheduleOverrides)))
      const frame=scenarioFrame({scenario,now,schedule,sites,rules,overrides:appliesOverrides?event.overrides:undefined})
      changes.push(query(db,'DELETE FROM tracking_points WHERE dataset=? AND worker_id=? AND timestamp>=? AND timestamp<?',d,w.id,day,day+86400000))
      history.delete(w.id)
      for(const p of frame.points)incoming.push({...p,worker_id:w.id,device_id:'sim-'+w.id,event_id:crypto.randomUUID()})
    }
    changes.push(query(db,'UPDATE simulation_settings SET now=? WHERE id=1',now),audit(db,event.actor,'Skenario '+event.scenario+' '+(all?'semua':event.worker_id),d))
  }
  if(event.type==='tick'&&sim){
    for(const w of workers){
      const schedule=effective.get(w.id)
      if(!schedule)continue
      for(let time=sim.now+MINUTE;time<=now;time+=MINUTE){
        const p=autoPoint({now:time,schedule,sites,seed:sim.seed+'-'+w.id,probability:sim.probability})
        if(p)incoming.push({...p,worker_id:w.id,device_id:'sim-'+w.id,event_id:'auto-'+time})
      }
    }
    changes.push(query(db,'UPDATE simulation_settings SET now=?,last_tick=? WHERE id=1',now,event.slot))
  }
  for(const p of incoming){
    validatePoint(p)
    if(wibDayStart(p.timestamp)!==day)continue
    if(!history.has(p.worker_id))history.set(p.worker_id,[])
    history.get(p.worker_id)!.push(p)
  }
  if(incoming.length)changes.push(query(db,`INSERT OR IGNORE INTO tracking_points SELECT ?,j.value->>'$.worker_id',j.value->>'$.event_id',j.value->>'$.device_id',j.value->>'$.latitude',j.value->>'$.longitude',j.value->>'$.timestamp',j.value->>'$.speed',j.value->>'$.accuracy',? FROM json_each(?) j`,d,real,JSON.stringify(incoming)))
  const reports:Report[]=[],freshCritical:string[]=[]
  let primaryAnomalyId:string|null=null
  for(const w of workers){
    const old=cached.find(c=>c.id===w.id)
    if(single&&single!==w.id&&old){reports.push(old);continue}
    const schedule=effective.get(w.id),points=history.get(w.id)||[]
    const evaluated:Evaluation=schedule?evaluate({now,schedule,sites,history:points,rules}):{status:'yellow',phase:'Jadwal belum tersedia',findings:[{code:'assignment',severity:'yellow',since:now,reason:'Jadwal personel belum tersedia.',recommendation:'Lengkapi jadwal dan geofence penugasan.'}]}
    reports.push({...w,...evaluated,site_id:schedule?.yard_id||''})
    for(const finding of evaluated.findings){
      const match=open.find(a=>a.worker_id===w.id&&a.code===finding.code)
      const evidence=JSON.stringify({sample_time:points.at(-1)?.timestamp,accuracy:points.at(-1)?.accuracy,site_id:schedule?.yard_id,evaluated_at:now})
      if(!match){
        const id=crypto.randomUUID()
        changes.push(query(db,'INSERT INTO anomalies(id,dataset,worker_id,code,severity,reason,recommendation,since,detected_at,evidence) VALUES(?,?,?,?,?,?,?,?,?,?)',id,d,w.id,finding.code,finding.severity,finding.reason,finding.recommendation,finding.since,now,evidence))
        if(finding.severity==='red')freshCritical.push(id)
        if(!primaryAnomalyId||finding.severity==='red')primaryAnomalyId=id
      }else if(match.severity!==finding.severity||match.reason!==finding.reason){
        changes.push(query(db,'UPDATE anomalies SET severity=?,reason=?,evidence=? WHERE id=?',finding.severity,finding.reason,evidence,match.id))
        if(match.severity!==finding.severity&&finding.severity==='red')freshCritical.push(match.id)
        if(!primaryAnomalyId||finding.severity==='red')primaryAnomalyId=match.id
      }else if(!primaryAnomalyId||finding.severity==='red'){
        primaryAnomalyId=match.id
      }
    }
    for(const a of open.filter(a=>a.worker_id===w.id&&!evaluated.findings.some(f=>f.code===a.code))){
      changes.push(query(db,"UPDATE anomalies SET resolved_at=?,resolved_by='engine',note='Kondisi deteksi berakhir' WHERE id=?",now,a.id))
    }
  }
  const status=aggregate(reports.map(r=>r.status)),findings=reports.flatMap(w=>w.findings)
  const priority=findings.find(f=>f.severity==='red')||findings[0]
  const summary={status,personnel:reports.filter(w=>w.status!=='inactive').length,active:findings.length,updated_at:real,now,summary:await assistedSummary(summarize(status),priority?[priority.recommendation]:[]),priority:priority?.recommendation||(status==='green'?'Tidak perlu tindakan':'Di luar periode tracking'),poll_seconds:rules.poll_seconds}
  function alert(id:string,level:Status,kind:'status'|'critical'|'reminder',anomalyId:string|null=null){
    changes.push(notificationStatement({DB:db},{dataset:d,eventKey:id,level,kind,processingStartedAt,at:now,anomalyId:anomalyId??undefined}))
  }
  if(previous?.status!==status||event.type==='reset'){
    const id=crypto.randomUUID()
    changes.push(query(db,'INSERT INTO status_history VALUES(?,?,?,?,?)',id,d,status,now,summary.summary))
    if(previous||status!=='inactive')alert(id,status,'status',primaryAnomalyId)
  }else if(freshCritical.length)alert('critical-'+freshCritical[0],status,'critical',freshCritical[0])
  if(event.type==='tick'&&status==='red'&&open.some(a=>a.severity==='red'&&now-a.detected_at>=rules.reminder_minutes*MINUTE)){
    alert('reminder-'+d+'-'+Math.floor(now/(rules.reminder_minutes*MINUTE)),status,'reminder')
  }
  const guard=query(db,'INSERT INTO version_guard SELECT CASE WHEN version=? THEN 1 ELSE 0 END FROM snapshots WHERE dataset=?',snap.version,d)
  await db.batch([guard,...changes,query(db,'UPDATE snapshots SET version=version+1,summary=?,workers=? WHERE dataset=?',JSON.stringify(summary),JSON.stringify(reports),d),db.prepare('DELETE FROM version_guard')])
  const selected=event.type==='manual'?reports.find(r=>r.id===event.worker_id):undefined
  const reason=selected?.findings.map(f=>f.reason).join(' ')||'Tidak ada temuan aktif; sampel GPS sintetis memenuhi aturan yang berlaku.'
  const diagnostics=reports.map(report=>{
    const points=history.get(report.id)||[]
    const latest=points.at(-1)?.timestamp
    return {worker_id:report.id,status:report.status,phase:report.phase,
      findings:report.findings.map(f=>({code:f.code,severity:f.severity,since:f.since})),
      sample_count:points.length,latest_sample_at:latest??null,
      latest_age_minutes:latest===undefined?null:(now-latest)/MINUTE}
  })
  const scenarioCode=event.type==='manual'?event.scenario:''
  const dominant=selected?.findings.find(f=>f.severity==='red')||
    selected?.findings.find(f=>f.code===scenarioCode)||selected?.findings[0]||null
  const staleNonTarget=diagnostics.filter(item=>(event.type!=='manual'||item.worker_id!==event.worker_id)&&
    (item.latest_age_minutes===null||item.latest_age_minutes>rules.stale_yellow_min))
  const expectedStatuses=event.type==='manual'?workers.map(w=>expectedScenarioStatus({
    scenario:event.scenario==='normal'||w.id!==event.worker_id?'normal':event.scenario,
    now,schedule:effective.get(w.id)!,sites,rules,
    overrides:w.id===event.worker_id?event.overrides:undefined
  })).filter((value):value is Status=>value!==null):[]
  const expectedSelected=event.type==='manual'&&selected?expectedScenarioStatus({
    scenario:event.scenario,now,schedule:effective.get(event.worker_id)!,sites,rules,overrides:event.overrides
  }):null
  return {
    summary,points:incoming.length,
    findings:event.type==='manual'&&event.scenario!=='normal'?selected?.findings||[]:findings,
    ...(event.type==='manual'?{evaluation:{
      worker_id:event.scenario==='normal'?'semua':event.worker_id,
      expected_status:event.scenario==='normal'?aggregate(expectedStatuses):expectedSelected,
      actual_status:event.scenario==='normal'?status:selected?.status||'inactive',
      summary_status:status,
      phase:event.scenario==='normal'?'Normalisasi seluruh personel':selected?.phase||'Tidak aktif',
      reason,
      dominant_finding:dominant?{code:dominant.code,severity:dominant.severity,since:dominant.since,reason:dominant.reason}:null,
      worker_diagnostics:diagnostics,
      stale_non_target:staleNonTarget
    }}:{})
  }
}

