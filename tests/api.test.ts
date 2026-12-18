import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler, { scheduledTick } from '../worker/index'
import type { Env } from '../worker/common'

/** Adaptor transaksi SQLite lokal. Query, trigger, migrasi, dan handler berasal dari aplikasi. */
function openDatabase(filename: string) {
  const sql = new DatabaseSync(filename)
  sql.exec('PRAGMA foreign_keys=ON')
  function prepare(query: string) {
    const statement = sql.prepare(query)
    let params: SQLInputValue[] = []
    return {
      bind(...values: SQLInputValue[]) { params = values; return this },
      run() {
        const results = statement.all(...params)
        const changes = sql.prepare('SELECT changes() AS n').get()!.n
        return { results, meta: { changes } }
      },
      first(field?: string) {
        const row = statement.get(...params)
        return (field ? row?.[field] : row) ?? null
      },
      all() { return this.run() },
    }
  }
  const DB = {
    prepare,
    batch(stmts: ReturnType<typeof prepare>[]) {
      sql.exec('BEGIN')
      try {
        const results = stmts.map(stmt => stmt.run())
        sql.exec('COMMIT')
        return results
      } catch (err) { sql.exec('ROLLBACK'); throw err }
    },
  } as unknown as D1Database
  return { sql, env: { DB } as Env }
}
const origin = 'https://sentra.example'
const minute = 60_000
const monday = Date.parse('2026-12-14T00:00:00+07:00')
let realtime: number
let directory: string
let filename: string
let db: ReturnType<typeof openDatabase>
let password: string
type Client = { cookie: string; csrf: string }
type Data = Record<string, unknown>
function value(query: string, ...params: SQLInputValue[]) {
  return Object.values(db.sql.prepare(query).get(...params) ?? {})[0]
}
async function request(path: string, data?: Data, client?: Client, extra: Record<string,string> = {}) {
  const headers: Record<string,string> = data ? { 'Content-Type':'application/json', Origin:origin } : {}
  if (client) { headers.Cookie = client.cookie; headers['X-CSRF-Token'] = client.csrf }
  const background: Promise<unknown>[] = []
  const ctx = { waitUntil(p:Promise<unknown>) { background.push(p) } } as ExecutionContext
  const req = new Request(origin+'/api/'+path,{
    method:data ? 'POST' : 'GET', headers:{...headers,...extra}, body:data ? JSON.stringify(data) : undefined
  })
  const response = await handler.fetch(req, db.env, ctx)
  await Promise.all(background)
  return { response, status:response.status, body:await response.json() }
}
async function signin(role: 'direktur' | 'admin'): Promise<Client> {
  const result = await request('login',{username:role,password})
  expect(result.status).toBe(200)
  const full = result.response.headers.get('set-cookie') ?? ''
  expect(full).toContain('__Host-sentra=')
  for (const flag of ['HttpOnly','Secure','SameSite=Strict','Path=/']) expect(full).toContain(flag)
  return {cookie:full.split(';')[0],csrf:result.body.csrf}
}
function provisionLive() {
  const token = randomBytes(24).toString('hex')
  const sql=db.sql
  sql.exec(`
    INSERT INTO workers SELECT 'LIVE',id,name,position FROM workers WHERE dataset='DEMO' AND id='p01';
    INSERT INTO sites SELECT 'LIVE',id,name,kind,latitude,longitude FROM sites WHERE dataset='DEMO';
    INSERT INTO geofences SELECT 'LIVE',site_id,radius FROM geofences WHERE dataset='DEMO';
    INSERT INTO schedules SELECT 'LIVE',worker_id,settings FROM schedules WHERE dataset='DEMO' AND worker_id='p01';
  `)
  sql.prepare('INSERT INTO devices VALUES(?,?,?,?)').run('gps-1',createHash('sha256').update(token).digest('hex'),'LIVE','p01')
  return token
}
const gpsPoint = () => ({
  device_id:'gps-1',worker_id:'p01',event_id:'observation-1',timestamp:realtime,
  latitude:-6.174,longitude:106.948,speed:0,accuracy:5
})
const sendGps = (token:string, extras:Data = {}) =>
  request('gps/ingest',{...gpsPoint(),...extras},undefined,{Authorization:'Bearer '+token})
const simulate = (client:Client, scenario:string, extras:Data={}) =>
  request('simulator/manual',{worker_id:'p01',scenario,now:realtime,...extras},client)

beforeEach(()=>{
  realtime = monday + 540 * minute
  vi.spyOn(Date,'now').mockImplementation(()=>realtime)
  directory = mkdtempSync(join(tmpdir(),'sentra-api-test-'))
  filename = join(directory,'api.sqlite')
  db=openDatabase(filename)
  const migrations = new URL('../migrations/',import.meta.url)
  for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort()) {
    db.sql.exec(readFileSync(new URL(file,migrations),'utf8'))
  }
  password = randomBytes(25).toString('base64url')
  const salt = randomBytes(16).toString('hex')
  const hash = pbkdf2Sync(password,salt,100000,64,'sha512').toString('hex')
  for (const role of ['direktur','admin']) {
    db.sql.prepare('INSERT INTO users VALUES(?,?,?,?)').run('account-'+role,role,role,salt+'$'+hash)
  }
})
afterEach(()=>{
  db.sql.close(); unlinkSync(filename); rmdirSync(directory)
  vi.restoreAllMocks()
})

describe('kontrak REST, autentikasi dan dataset',()=>{
  it('memvalidasi autentikasi, role, asal permintaan, CSRF, dan mencabut sesi logout',async()=>{
    expect((await request('monitoring/summary')).status).toBe(401)
    expect((await request('login',{username:'admin',password:'salah'})).status).toBe(401)
    const director=await signin('direktur'),admin=await signin('admin')
    expect((await request('me',undefined,director)).body.role).toBe('direktur')
    expect((await request('monitoring/summary',undefined,director)).status).toBe(200)
    expect((await request('workers',undefined,director)).status).toBe(403)
    expect((await request('simulator/start',{},director)).status).toBe(403)
    expect((await request('simulator/start',{},admin,{Origin:'https://external.example'})).status).toBe(403)
    expect((await request('simulator/start',{},admin,{'X-CSRF-Token':''})).status).toBe(403)
    expect((await request('workers',undefined,admin)).body).toHaveLength(9)
    expect((await request('workers?dataset=LIVE',undefined,admin)).body).toHaveLength(0)
    expect((await request('simulator/start?dataset=LIVE',{},admin)).status).toBe(400)
    expect((await request('rules?dataset=OTHER',undefined,admin)).status).toBe(400)
    const out=await request('logout',{},director)
    expect(out.response.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await request('me',undefined,director)).status).toBe(401)
    expect((await request('me',undefined,admin)).status).toBe(200)
    expect((await request('audit',undefined,admin)).body).toEqual(expect.arrayContaining([expect.objectContaining({action:'Logout'})]))
  })
  it('melaporkan subscription push hanya untuk sesi yang sedang masuk',async()=>{
    const admin=await signin('admin'),director=await signin('direktur')
    expect((await request('push/config',undefined,admin)).body).toMatchObject({enabled:false,publicKey:null,subscribed:false})
    const session=db.sql.prepare('SELECT id FROM sessions WHERE user_id=?').get('account-admin') as {id:string}
    db.sql.prepare('INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth,updated_at) VALUES(?,?,?,?,?,?)')
      .run('account-admin',session.id,'https://fcm.googleapis.com/fcm/send/test','test-key','test-auth',realtime)
    expect((await request('push/config',undefined,admin)).body.subscribed).toBe(true)
    expect((await request('push/config',undefined,director)).body.subscribed).toBe(false)
    expect((await request('push/diagnostics',undefined,admin)).body).toMatchObject([
      {username:'admin',device_id:expect.any(Number),delivery_state:null,service_worker_status:null}
    ])
    expect((await request('push/diagnostics',undefined,director)).status).toBe(403)
    expect((await request('push/test',{level:'purple'},admin)).status).toBe(400)
    expect((await request('push/receipt',{token:'short',phase:'displayed'})).status).toBe(400)
    expect((await request('push/receipt',{token:'A'.repeat(43),phase:'displayed'})).status).toBe(404)
  },15000)
  it('membatasi percobaan masuk berulang',async()=>{
    for(let i=0;i<10;i++) expect((await request('login',{username:'admin',password:'salah'})).status).toBe(401)
    expect((await request('login',{username:'admin',password})).status).toBe(429)
  })
  it('menerima posisi LIVE terautentikasi sekali dan menjaga urutan histori ketika data terlambat',async()=>{
    const token=provisionLive(),director=await signin('direktur')
    expect((await sendGps('tidakvalid')).status).toBe(401)
    expect((await sendGps(token,{worker_id:'p02'})).status).toBe(401)
    expect((await sendGps(token,{severity:'red'})).status).toBe(400)
    expect((await sendGps(token,{latitude:91})).status).toBe(400)
    expect((await sendGps(token,{timestamp:realtime+minute})).status).toBe(422)
    const first=await sendGps(token,{timestamp:new Date(realtime).toISOString()})
    expect(first.status).toBe(200)
    expect(first.body.summary.status).toBe('green')
    expect((await sendGps(token)).body.duplicate).toBe(true)
    const older=await sendGps(token,{event_id:'older',timestamp:realtime-minute})
    expect(older.status).toBe(200)
    const detail=await request('monitoring/detail?dataset=LIVE',undefined,director)
    expect(detail.body.workers).toHaveLength(1)
    expect(detail.body.workers[0].points.map((p:{timestamp:number})=>p.timestamp)).toEqual([realtime-minute,realtime])
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(0)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='LIVE'")).toBe(2)
    expect((await request('notifications?dataset=LIVE',undefined,director)).body.length).toBeGreaterThan(0)
  })
  it('mengabaikan titik di luar shift saat pengukuran maupun penerimaan',async()=>{
    const token=provisionLive()
    expect((await sendGps(token,{timestamp:monday+359*minute})).body.ignored).toBe(true)
    realtime=monday+1020*minute
    expect((await sendGps(token,{timestamp:monday+1019*minute})).body.ignored).toBe(true)
    expect(value('SELECT count(*) FROM tracking_points')).toBe(0)
  })
  it('menerapkan batas per perangkat GPS, sekalipun event dikirim ulang',async()=>{
    const token=provisionLive()
    for(let i=0;i<12;i++) expect((await sendGps(token)).status).toBe(200)
    expect((await sendGps(token)).status).toBe(429)
    expect(value('SELECT count(*) FROM tracking_points')).toBe(1)
  })
})
describe('status lintas sesi, tindak lanjut dan persistensi',()=>{
  it('dua akun melihat hijau, kuning, merah, hijau melalui backend serta histori dan inbox',async()=>{
    const admin=await signin('admin'), director=await signin('direktur')
    for(const [scenario,extras,status] of [
      ['normal',{},'green'],['custom',{accuracy:200},'yellow'],['late',{},'red'],['recovery',{},'green']
    ] as const){
      const result=await simulate(admin,scenario,extras)
      expect(result.status).toBe(200)
      const summary=await request('monitoring/summary',undefined,director)
      expect(summary.body.status).toBe(status)
      expect(summary.body.personnel).toBe(9)
    }
    const history=(await request('monitoring/history',undefined,director)).body
    expect(history.map((r:{status:string})=>r.status)).toEqual(['green','red','yellow','green'])
    expect((await request('notifications',undefined,director)).body.length).toBe(4)
    expect((await request('monitoring/history?dataset=LIVE',undefined,director)).body).toHaveLength(0)
  })
  it.each([
    ['normal',485,{},'green'],
    ['not_departed',425,{},'yellow'],
    ['late_risk',479,{},'yellow'],
    ['late',490,{},'yellow'],
    ['late',500,{},'red'],
    ['outside',540,{},'yellow'],
    ['outside',540,{duration_minutes:20},'red'],
    ['idle',540,{duration_minutes:35},'yellow'],
    ['wrong_yard',540,{duration_minutes:10},'yellow'],
    ['signal_loss',540,{},'yellow'],
    ['signal_loss',540,{duration_minutes:20},'red'],
    ['recovery',485,{},'green']
  ] as const)('API DEMO menghasilkan %s sesuai ambang pada menit %d',async(scenario,minuteOfDay,extras,expected)=>{
    const admin=await signin('admin'),director=await signin('direktur')
    const result=await simulate(admin,scenario,{...extras,now:monday+minuteOfDay*minute})
    expect(result.status).toBe(200)
    expect(result.body.evaluation).toMatchObject({
      expected_status:expected,actual_status:expected,summary_status:expected
    })
    expect(result.body.evaluation.reason).toBeTruthy()
    expect((await request('monitoring/summary',undefined,director)).body.status).toBe(expected)
  })
  it('menjaga baseline segar pada tanggal produksi dan tidak menaikkan empat skenario kuning menjadi merah',async()=>{
    const admin=await signin('admin')
    const tuesday=Date.parse('2026-12-15T00:00:00+07:00')
    const cases=[
      ['outside','p01',570,{duration_minutes:10},'yellow'],
      ['idle','p02',645,{duration_minutes:35},'yellow'],
      ['wrong_yard','p03',660,{duration_minutes:10},'yellow'],
      ['signal_loss','p04',840,{duration_minutes:10},'yellow']
    ] as const
    for(const [scenario,workerId,minuteOfDay,extras,expected] of cases){
      const result=await request('simulator/manual',{worker_id:workerId,scenario,now:tuesday+minuteOfDay*minute, ...extras},admin)
      expect(result.status).toBe(200)
      expect(result.body.evaluation).toMatchObject({expected_status:expected,actual_status:expected})
      expect(result.body.evaluation.reason).not.toContain('Terlambat')
      expect(result.body.evaluation.dominant_finding?.severity).toBe('yellow')
      expect(result.body.evaluation.stale_non_target).toEqual([])
      expect(result.body.evaluation.worker_diagnostics).toHaveLength(9)
      const reports=JSON.parse(String(value("SELECT workers FROM snapshots WHERE dataset='DEMO'"))) as {id:string;status:string}[]
      expect(reports).toHaveLength(9)
      expect(reports.filter(r=>r.status==='red')).toEqual([])
    }
  })
  it.each([
    ['p01','cakung',570,-6.177],['p03','marunda',660,-6.174]
  ] as const)('input khusus %s menyimpan 19 titik tanpa kedatangan sintetis',async(worker_id,yard_id,time,latitude)=>{
    const admin=await signin('admin')
    const day=Date.parse('2026-12-15T00:00:00+07:00')
    const result=await simulate(admin,'custom',{worker_id,yard_id,now:day+time*minute,latitude,
      longitude:106.948,speed:5,accuracy:5,duration_minutes:10,connected:true,permitted:false})
    expect(result.body).toMatchObject({points:19,evaluation:{expected_status:null,actual_status:'red',
      dominant_finding:{code:'late',since:day+480*minute},stale_non_target:[]}})
  })
  it('mempertahankan bukti tiba saat outside dan wrong_yard menerima koordinat eksplisit',async()=>{
    const admin=await signin('admin')
    const tuesday=Date.parse('2026-12-15T00:00:00+07:00')
    const cases=[
      {scenario:'outside',worker_id:'p01',now:tuesday+570*minute,yard_id:'cakung',latitude:-6.177,longitude:106.948,speed:5,accuracy:5,duration_minutes:10,connected:true,permitted:false,code:'outside'},
      {scenario:'wrong_yard',worker_id:'p03',now:tuesday+660*minute,yard_id:'marunda',latitude:-6.174,longitude:106.948,speed:5,accuracy:5,duration_minutes:10,connected:true,permitted:false,code:'wrong_yard'}
    ] as const
    for(const item of cases){
      const result=await request('simulator/manual',item,admin)
      expect(result.status).toBe(200)
      expect(result.body.evaluation).toMatchObject({expected_status:'yellow',actual_status:'yellow',summary_status:'yellow'})
      expect(result.body.evaluation.dominant_finding?.severity).toBe('yellow')
      expect(result.body.findings.map((finding:{code:string})=>finding.code)).toContain(item.code)
      expect(result.body.evaluation.reason).not.toContain('Belum ada bukti tiba')
      expect(result.body.evaluation.stale_non_target).toEqual([])
      const points=db.sql.prepare('SELECT latitude,longitude,timestamp FROM tracking_points WHERE dataset=\'DEMO\' AND worker_id=? ORDER BY timestamp').all(item.worker_id) as {latitude:number;longitude:number;timestamp:number}[]
      expect(points.length).toBeGreaterThan(1)
      expect(points[0].timestamp).toBeLessThan(item.now)
    }
  })
  it('menjalankan tiga siklus hijau-kuning-merah-kuning-hijau dan memeriksa inbox serta outbox tiap transisi',async()=>{
    const admin=await signin('admin'),director=await signin('direktur')
    const session=db.sql.prepare('SELECT id FROM sessions WHERE user_id=?').get('account-direktur') as {id:string}
    db.sql.prepare('INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth,updated_at) VALUES(?,?,?,?,?,?)')
      .run('account-direktur',session.id,'https://fcm.googleapis.com/fcm/send/fixture','fixture-key','fixture-auth',realtime)
    let previous='inactive',transitions=0
    for(let cycle=0;cycle<3;cycle++){
      const base=485+cycle*60
      for(const [scenario,minuteOfDay,extras,expected] of [
        ['normal',base,{},'green'],
        ['outside',base+10,{duration_minutes:10},'yellow'],
        ['late',base+20,{},'red'],
        ['outside',base+30,{duration_minutes:10},'yellow'],
        ['recovery',base+40,{},'green']
      ] as const){
        const result=await simulate(admin,scenario,{...extras,now:monday+minuteOfDay*minute})
        expect(result.status).toBe(200)
        expect(result.body.evaluation).toMatchObject({expected_status:expected,actual_status:expected,summary_status:expected})
        expect((await request('monitoring/summary',undefined,director)).body.status).toBe(expected)
        const inbox=(await request('notifications',undefined,director)).body as {level:string;url:string}[]
        expect(inbox[0].level).toBe(expected)
        if(previous!==expected){
          transitions++
          if(expected==='yellow'||expected==='red')expect(inbox[0].url).toContain('anomaly=')
          expect(value('SELECT state FROM push_deliveries ORDER BY id DESC LIMIT 1')).toBe('queued')
        }
        expect(value("SELECT count(*) FROM push_deliveries")).toBe(transitions)
        previous=expected
      }
    }
    expect(transitions).toBe(13)
  })
  it('ack direktur menyisakan peringatan aktif dan penyelesaian admin merekam alasan',async()=>{
    const admin=await signin('admin'),director=await signin('direktur')
    await simulate(admin,'normal'); await simulate(admin,'late')
    const id=String(value("SELECT id FROM anomalies WHERE resolved_at IS NULL AND code='late'"))
    expect((await request('anomalies/'+id+'/ack?dataset=LIVE',{},director)).status).toBe(404)
    expect((await request('anomalies/'+id+'/ack',{},director)).status).toBe(200)
    expect(db.sql.prepare('SELECT ack_by,resolved_at FROM anomalies WHERE id=?').get(id)).toMatchObject({ack_by:'direktur',resolved_at:null})
    expect((await request('monitoring/summary',undefined,director)).body).toMatchObject({status:'red',active:1})
    const path='anomalies/'+id+'/resolve'
    expect((await request(path,{note:'Sudah dikonfirmasi'},director)).status).toBe(403)
    expect((await request(path,{},admin)).status).toBe(400)
    expect((await request(path,{note:'Tugas dikonfirmasi.'},admin)).status).toBe(200)
    expect(db.sql.prepare('SELECT resolved_by,note FROM anomalies WHERE id=?').get(id)).toMatchObject({resolved_by:'admin',note:'Tugas dikonfirmasi.'})
    const summary=(await request('monitoring/summary',undefined,director)).body
    expect(summary.active).toBe(0)
    expect(summary.status).toBe('green')
    const detail=(await request('monitoring/detail',undefined,director)).body
    expect(detail.workers.find((w:{id:string})=>w.id==='p01')).toMatchObject({status:'green',phase:'Ditinjau manusia'})
    await simulate(admin,'late')
    expect((await request('monitoring/summary',undefined,director)).body).toMatchObject({status:'red',active:1})
  })
  it('menjaga akses sesi, perilaku dan histori melalui buka ulang database file',async()=>{
    const admin=await signin('admin'), director=await signin('direktur')
    await simulate(admin,'normal'); await simulate(admin,'late')
    const summary=(await request('monitoring/summary',undefined,director)).body
    db.sql.close(); db=openDatabase(filename)
    expect((await request('me',undefined,admin)).body.role).toBe('admin')
    expect((await request('monitoring/summary',undefined,director)).body).toEqual(summary)
    expect((await request('monitoring/history',undefined,director)).body).toHaveLength(2)
    expect(value('SELECT count(*) FROM tracking_points')).toBe(9)
  })
})
describe('cron backend dan simulator',()=>{
  it('start, tick tanpa browser, duplikasi slot, pause, resume, stop, reset terisolasi dari LIVE',async()=>{
    const token=provisionLive(),admin=await signin('admin')
    await sendGps(token)
    const command=(name:string,b:Data={})=>request('simulator/'+name,b,admin)
    expect((await command('config',{now:realtime,interval_minutes:2,seed:42,probability:0})).status).toBe(200)
    expect((await command('start')).body.state).toBe('running')
    const manual=await simulate(admin,'late')
    expect(manual.status).toBe(200)
    expect(manual.body).toMatchObject({auto_paused:true,evaluation:{expected_status:'red',actual_status:'red'}})
    expect((await request('simulator',undefined,admin)).body.state).toBe('paused')
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(9)
    await command('reset')
    await command('config',{now:realtime,interval_minutes:2,seed:42,probability:0})
    expect((await command('start')).body.state).toBe('running')
    const start=realtime
    realtime += minute
    await scheduledTick(db.env,realtime)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(0)
    expect(value('SELECT now FROM simulation_settings')).toBe(start)
    await scheduledTick(db.env,realtime)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(0)
    realtime += minute
    await scheduledTick(db.env,realtime)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(18)
    expect(value('SELECT now FROM simulation_settings')).toBe(start+2*minute)
    expect((await command('pause')).body.state).toBe('paused')
    realtime += minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT now FROM simulation_settings')).toBe(start+2*minute)
    expect((await command('resume')).body.state).toBe('running')
    realtime += minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT now FROM simulation_settings')).toBe(start+2*minute)
    realtime += minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT now FROM simulation_settings')).toBe(start+4*minute)
    expect((await command('stop')).body.state).toBe('stopped')
    expect((await command('reset')).status).toBe(200)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(0)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='LIVE'")).toBe(1)
    expect(value('SELECT state FROM simulation_settings')).toBe('stopped')
    expect(value('SELECT now FROM simulation_settings')).toBe(monday+360*minute)
  })
  it.each([5,15])('menunggu %i menit sebelum memproses interval simulator berikutnya',async interval=>{
    const admin=await signin('admin')
    const command=(name:string,b:Data={})=>request('simulator/'+name,b,admin)
    const start=realtime
    await command('config',{now:start,interval_minutes:interval,seed:42,probability:0})
    await command('start')
    realtime+= (interval-1)*minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT now FROM simulation_settings')).toBe(start)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(0)
    realtime+=minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT now FROM simulation_settings')).toBe(start+interval*minute)
    expect(value("SELECT count(*) FROM tracking_points WHERE dataset='DEMO'")).toBe(9*interval)
  })
  it('cron menandai data LIVE kedaluwarsa dan membersihkan lokasi sesuai retensi',async()=>{
    const token=provisionLive(),d=await signin('direktur')
    await sendGps(token)
    realtime+=16*minute
    await scheduledTick(db.env,realtime)
    expect((await request('monitoring/summary?dataset=LIVE',undefined,d)).body.status).toBe('red')
    db.sql.prepare('UPDATE tracking_points SET received_at=?').run(realtime-31*86400000)
    realtime=monday+600*minute
    await scheduledTick(db.env,realtime)
    expect(value('SELECT count(*) FROM tracking_points')).toBe(0)
  })
})
