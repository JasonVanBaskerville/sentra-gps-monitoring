import {defaultRules,type Schedule,type Site} from './engine'
import {num,only,query,requireValue,str,key,audit,type Body,type Dataset} from './common'
export type Person={id:string;name:string;position:string}
export type NamedSite=Site & {name:string}
export const defaults={...defaultRules,poll_seconds:20,retention_days:30,reminder_minutes:30,cooldown_minutes:2}
export type Settings=typeof defaults
export type Sim={state:'paused'|'running'|'stopped';now:number;interval_minutes:number;probability:number;seed:number;last_tick:number}
export async function settings(db:D1Database,d:Dataset):Promise<Settings>{
  const found=await query(db,'SELECT settings FROM anomaly_rules WHERE dataset=?',d).first<string>('settings')
  return {...defaults,...JSON.parse(found||'{}')}
}
export async function catalog(db:D1Database,d:Dataset){
  const [workers,sites,schedules]=await db.batch([query(db,'SELECT id,name,position FROM workers WHERE dataset=? ORDER BY id',d),query(db,'SELECT s.id,s.name,s.kind,s.latitude,s.longitude,g.radius FROM sites s JOIN geofences g ON s.id=g.site_id AND s.dataset=g.dataset WHERE s.dataset=? ORDER BY s.id',d),query(db,'SELECT worker_id,settings FROM schedules WHERE dataset=?',d)])
  return {workers:workers.results as Person[],sites:sites.results as NamedSite[],schedules:(schedules.results as {worker_id:string;settings:string}[]).map(s=>({worker_id:s.worker_id,...JSON.parse(s.settings)}) as Schedule & {worker_id:string;exempt_date?:string})}
}
export async function configure(db:D1Database,d:Dataset,kind:string,b:Body,actor:string){
  let writes:D1PreparedStatement[]=[]
  if(kind==='workers'){
    const id=key(b.id)
    writes=[query(db,'INSERT INTO workers VALUES(?,?,?,?) ON CONFLICT(dataset,id) DO UPDATE SET name=excluded.name,position=excluded.position',d,id,str(b.name,'nama'),str(b.position,'jabatan'))]
  }else if(kind==='sites'){
    const id=key(b.id),type=str(b.kind,'jenis lokasi')
    requireValue(['yard','mess','office','restricted'].includes(type),'Jenis lokasi tidak valid')
    writes=[query(db,'INSERT INTO sites VALUES(?,?,?,?,?,?) ON CONFLICT(dataset,id) DO UPDATE SET name=excluded.name,kind=excluded.kind,latitude=excluded.latitude,longitude=excluded.longitude',d,id,str(b.name,'nama'),type,num(b.latitude,-89,89,'lintang'),num(b.longitude,-180,180,'bujur')),query(db,'INSERT INTO geofences VALUES(?,?,?) ON CONFLICT(dataset,site_id) DO UPDATE SET radius=excluded.radius',d,id,num(b.radius,5,10000,'radius'))]
  }else if(kind==='schedules'){
    const id=key(b.worker_id),yard=key(b.yard_id),mess=key(b.mess_id)
    const c=await catalog(db,d)
    requireValue(c.workers.some(w=>w.id===id)&&c.sites.some(s=>s.id===yard&&s.kind==='yard')&&c.sites.some(s=>s.id===mess&&s.kind==='mess'),'Periksa pekerja, yard dan mess')
    const minute=(k:string)=>num(b[k],0,1440,k)
    const s={track_start:minute('track_start'),work_start:minute('work_start'),work_end:minute('work_end'),depart_by:minute('depart_by'),tolerance:num(b.tolerance,0,240,'toleransi'),days:b.days,yard_id:yard,mess_id:mess,exempt:b.exempt===true,static_activity:b.static_activity===true,exempt_date:b.exempt_date||undefined,break_start:b.break_start==null?undefined:minute('break_start'),break_end:b.break_end==null?undefined:minute('break_end'),excluded_dates:b.excluded_dates||[]}
    requireValue(Array.isArray(s.days)&&s.days.every(x=>Number.isInteger(x)&&x>=0&&x<7),'Periksa hari kerja')
    const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)
    requireValue((!s.exempt_date||date(s.exempt_date))&&Array.isArray(s.excluded_dates)&&s.excluded_dates.every(date),'Periksa tanggal izin')
    requireValue(s.track_start<=s.depart_by&&s.depart_by<=s.work_start&&s.work_start<s.work_end,'Urutan jam jadwal tidak valid')
    requireValue(s.break_start===undefined&&s.break_end===undefined||s.break_start!==undefined&&s.break_end!==undefined&&s.break_end>s.break_start,'Periksa waktu istirahat')
    writes=[query(db,'INSERT INTO schedules VALUES(?,?,?) ON CONFLICT(dataset,worker_id) DO UPDATE SET settings=excluded.settings',d,id,JSON.stringify(s))]
  }else{
    only(b,Object.keys(defaults))
    const merged=await settings(db,d)
    for(const [field,v] of Object.entries(b)){
      const range:Record<string,[number,number]>={poll_seconds:[15,30],retention_days:[1,365],cooldown_minutes:[0,120],reminder_minutes:[1,1440],repeat_visits:[2,30]}
      const [min,max]=range[field]??[1,1440]
      merged[field as keyof Settings]=num(v,min,max,field)
    }
    requireValue(merged.stale_red_min>=merged.stale_yellow_min&&merged.outside_red_min>=merged.outside_yellow_min,'Batas merah harus sesudah batas kuning')
    writes=[query(db,'INSERT INTO anomaly_rules VALUES(?,?) ON CONFLICT(dataset) DO UPDATE SET settings=excluded.settings',d,JSON.stringify(merged))]
  }
  await db.batch([...writes,query(db,'UPDATE snapshots SET version=version+1 WHERE dataset=?',d),audit(db,actor,'Mengubah '+kind+' '+String(b.id||b.worker_id||''),d)])
}

