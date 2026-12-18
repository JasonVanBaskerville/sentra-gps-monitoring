import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createECDH, generateKeyPairSync, randomBytes, createPublicKey, verify } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allowedEndpoint, drainPush, inbox, notify, pushConfig, pushTest, recordPushReceipt, subscribe, unsubscribe, validSubscription } from '../worker/push'
import { digest } from '../worker/common'
import type { PushEnv } from '../worker/push'

function testDb() {
  const sql = new DatabaseSync(':memory:')
  sql.exec('PRAGMA foreign_keys=ON')
  sql.exec('CREATE TABLE anomaly_rules(dataset TEXT PRIMARY KEY,settings TEXT NOT NULL)')
  sql.exec(readFileSync(new URL('../migrations/0002_push.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0005_push_receipts.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0006_push_latency.sql', import.meta.url), 'utf8'))
  function prepare(query: string) {
    const statement = sql.prepare(query)
    let params: any[] = []
    return {
      bind(...values: any[]) { params = values; return this },
      run() { const results=statement.all(...params);return { results,meta:{changes:sql.prepare('SELECT changes() n').get()?.n??0} } },
      all() { return this.run() },
      first() { return statement.get(...params) ?? null }
    }
  }
  const DB = { prepare, batch(statements: ReturnType<typeof prepare>[]) {
    sql.exec('BEGIN')
    try {
      const results = statements.map(st => st.run())
      sql.exec('COMMIT')
      return results
    } catch (err) { sql.exec('ROLLBACK'); throw err }
  } } as unknown as D1Database
  return { sql, DB }
}
function serviceWorker(clients: object) {
  const events: Record<string, (event: any) => void> = {}
  const registration = { showNotification: vi.fn(async () => {}) }
  const fetchMock=vi.fn(async()=>({ok:true,status:200}))
  const self = { location: { origin: 'https://sentra.example' }, clients, registration,
    addEventListener(name: string, handle: (event: any) => void) { events[name] = handle } }
  runInNewContext(readFileSync(new URL('../web/public/sw.js', import.meta.url), 'utf8'), { self, URL,fetch:fetchMock,console })
  async function fire(name: string, event: object) {
    let work: Promise<unknown> | undefined
    events[name]({ ...event, waitUntil(value: Promise<unknown>) { work = value } })
    await work
  }
  return { fire, registration,fetchMock }
}
describe('Interaksi service worker', () => {
  it('menampilkan payload generik dan meneruskan tautan detail untuk klik', async () => {
    const { registration, fire } = serviceWorker({})
    const url = '/?dataset=LIVE&detail=1&anomaly=23'
    await fire('push', { data: { json: () => ({ title: '🔴 KRITIS - SENTRA LIVE', body: 'Periksa monitoring.', tag: 'sentra-23', url }) } })
    expect(registration.showNotification).toHaveBeenCalledWith('🔴 KRITIS - SENTRA LIVE', expect.objectContaining({ tag: 'sentra-23', data: { url } }))
  })
  it('menunggu showNotification dan melaporkan receipt diterima serta ditampilkan',async()=>{
    const {fire,fetchMock,registration}=serviceWorker({})
    await fire('push',{data:{json:()=>({title:'SENTRA',receipt:'A'.repeat(43),tag:'sentra-7'})}})
    expect(registration.showNotification).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls.map(([,init])=>JSON.parse(String(init?.body)).phase)).toEqual(['received','displayed'])
  })
  it('membuka halaman detail pada tab yang sudah ada', async () => {
    const focus = vi.fn()
    const navigate = vi.fn(async () => ({ focus }))
    const { fire } = serviceWorker({ matchAll: async () => [{ url: 'https://sentra.example/', navigate }] })
    const close = vi.fn()
    await fire('notificationclick', { notification: { close, data: { url: '/?dataset=DEMO&detail=1' } } })
    expect(close).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith('https://sentra.example/?dataset=DEMO&detail=1')
    expect(focus).toHaveBeenCalledOnce()
  })
  it('membuka tab lokal baru untuk klik dengan tujuan luar origin', async () => {
    const openWindow = vi.fn()
    const { fire } = serviceWorker({ matchAll: async () => [], openWindow })
    await fire('notificationclick', { notification: { close() {}, data: { url: 'https://elsewhere.example/' } } })
    expect(openWindow).toHaveBeenCalledWith('https://sentra.example/?detail=1')
  })
})
const server = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const jwk = server.privateKey.export({ format: 'jwk' })
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]).toString('base64url')
function makeSub(path: string) {
  const receiver = createECDH('prime256v1')
  return { endpoint: 'https://fcm.googleapis.com/fcm/send/' + path, keys: {
    p256dh: receiver.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url')
  }, expirationTime: null }
}
describe('Web Push VAPID dan antrean SQLite', () => {
  let env: PushEnv
  let sql: DatabaseSync
  beforeEach(() => {
    const db = testDb()
    sql = db.sql
    env = { DB: db.DB, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: jwk.d, VAPID_SUBJECT: 'mailto:ops@example.org' }
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); sql.close() })
  it('menolak endpoint di luar layanan push yang didukung dan kunci rusak', async () => {
    expect(allowedEndpoint('https://example.org/push')).toBe(false)
    expect(allowedEndpoint('http://fcm.googleapis.com/push')).toBe(false)
    expect(allowedEndpoint('https://updates.push.services.mozilla.com/wpush/test')).toBe(true)
    expect(allowedEndpoint('https://web.push.apple.com/test')).toBe(true)
    await expect(validSubscription({ ...makeSub('bad'), keys: { auth: 'abc', p256dh: 'abc' } })).rejects.toMatchObject({ status: 400 })
  })
  it('mengirim ke empat perangkat dalam satu drain tanpa menunggu cron', async () => {
    for (let id = 1; id <= 4; id++) {
      await subscribe(env, id, 'session-' + id, makeSub('phone-' + id))
    }
    await notify(env, { dataset: 'DEMO', level: 'green', kind: 'status', eventKey: 'recovery' })
    const sender = vi.fn(async () => new Response(null, { status: 201 }))
    expect(await drainPush(env, sender)).toBe(4)
    expect(await drainPush(env, sender)).toBe(0)
    expect(sender).toHaveBeenCalledTimes(4)
  })
  it('mengisi inbox walau VAPID belum dikonfigurasi, mengisolasi riwayat dataset', async () => {
    env.VAPID_PRIVATE_KEY = undefined
    expect(pushConfig(env)).toEqual({ enabled: false, publicKey: null })
    await expect(subscribe(env, 1, 's1', makeSub('a'))).rejects.toMatchObject({ status: 503 })
    await notify(env, { dataset: 'LIVE', level: 'red', kind: 'status', eventKey: 'transition-1' })
    expect(await inbox(env, 1, 'DEMO')).toHaveLength(0)
    expect(await inbox(env, 1, 'LIVE')).toMatchObject([{ delivery: 'Inbox aplikasi' }])
  })
  it('mengantrekan sekali, menandatangani VAPID, mengirim payload terenkripsi dan mencatat penerimaan penyedia', async () => {
    const sub = makeSub('a')
    await subscribe(env, 7, 's1', sub)
    await subscribe(env, 7, 's1', sub)
    const notice = { dataset: 'DEMO', level: 'red', kind: 'critical', eventKey: 'crit-23', anomalyId: 23 } as const
    await notify(env, notice)
    await notify(env, notice)
    const sender = vi.fn(async (_endpoint: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      expect(headers.get('content-encoding')).toBe('aes128gcm')
      const auth = headers.get('authorization')!
      const token = /^vapid t=([^,]+), k=(.+)$/.exec(auth)!
      expect(token[2]).toBe(publicKey)
      const [header, claims, signature] = token[1].split('.')
      expect(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud).toBe(new URL(sub.endpoint).origin)
      expect(verify('sha256', Buffer.from(header + '.' + claims), { key: createPublicKey(server.privateKey), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
      const bytes = Buffer.from(init.body as Uint8Array)
      expect(bytes.toString()).not.toContain('SENTRA')
      expect(bytes.length).toBeGreaterThan(100)
      return new Response(null, { status: 201 })
    })
    expect(await drainPush(env, sender as typeof fetch)).toBe(1)
    expect(await drainPush(env, sender as typeof fetch)).toBe(0)
    expect(sender).toHaveBeenCalledOnce()
    expect(await inbox(env, 7, 'DEMO')).toMatchObject([{ delivery: expect.stringContaining('Diterima layanan push'), url: '/?dataset=DEMO&detail=1&anomaly=23' }])
    expect(sql.prepare('SELECT result,http_status FROM push_attempts').get()).toMatchObject({ result: 'accepted', http_status: 201 })
  })
  it('mengirim semua transisi status melalui antrean dengan urgency tinggi untuk hijau/kuning/merah', async () => {
    await subscribe(env, 7, 's1', makeSub('status'))
    const sent: { urgency: string | null; ttl: number }[] = []
    const sender = vi.fn(async (_endpoint: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      sent.push({ urgency: headers.get('urgency'), ttl: Number(headers.get('ttl')) })
      return new Response(null, { status: 201 })
    })
    for (const level of ['green', 'yellow', 'red'] as const) {
      await notify(env, { dataset: 'DEMO', level, kind: 'status', eventKey: 'status-' + level })
      expect(await drainPush(env, sender as typeof fetch)).toBe(1)
    }
    expect(sent.map(item => item.urgency)).toEqual(['high', 'high', 'high'])
    expect(sent.every(item => item.ttl > 0 && item.ttl <= 900)).toBe(true)
    expect(sql.prepare('SELECT level,title FROM notifications ORDER BY id').all()).toEqual([
      { level: 'green', title: '🟢 NORMAL - SENTRA DEMO' },
      { level: 'yellow', title: '🟡 PERHATIAN - SENTRA DEMO' },
      { level: 'red', title: '🔴 KRITIS - SENTRA DEMO' }
    ])
    expect(sql.prepare('SELECT count(*) n FROM push_attempts WHERE result=? AND http_status=?').get('accepted', 201)?.n).toBe(3)
  })
  it('membatasi uji per perangkat dan menghapus subscription 410', async () => {
    await subscribe(env, 7, 's1', makeSub('a'))
    await subscribe(env, 7, 's2', makeSub('b'))
    await pushTest(env, 7, 's1', 'DEMO')
    await expect(pushTest(env, 7, 's1', 'DEMO')).rejects.toMatchObject({ status: 429 })
    expect(await inbox(env, 8, 'DEMO')).toHaveLength(0)
    const sender = vi.fn(async () => new Response(null, { status: 410 }))
    await drainPush(env, sender)
    expect(sender).toHaveBeenCalledOnce()
    expect(sql.prepare('SELECT session_id FROM push_subscriptions').all()).toMatchObject([{ session_id: 's2' }])
    expect(sql.prepare('SELECT state,subscription_id FROM push_deliveries').get()).toMatchObject({ state: 'invalid', subscription_id: null })
  })
  it('mengirim tiap transisi dan reminder tanpa membuang delivery tertunda', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await subscribe(env, 7, 's1', makeSub('a'))
    sql.prepare('INSERT INTO anomaly_rules VALUES(?,?)').run('LIVE', JSON.stringify({ cooldown_minutes: 8 }))
    const sender = vi.fn(async () => new Response(null, { status: 201 }))
    const red = { dataset: 'LIVE', level: 'red' } as const
    await notify(env, { ...red, kind: 'status', eventKey: 'red1' })
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 60_000)
    await notify(env, { ...red, kind: 'reminder', eventKey: 'remind1' })
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 60_000)
    await notify(env, { ...red, kind: 'reminder', eventKey: 'remind2' })
    expect(await drainPush(env, sender)).toBe(1)
    expect(sql.prepare("SELECT count(*) n FROM push_deliveries WHERE state='superseded'").get()?.n).toBe(0)
    await notify(env, { ...red, dataset: 'DEMO', kind: 'status', eventKey: 'red1' })
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 6 * 60_000)
    expect(await drainPush(env, sender)).toBe(0)
    await notify(env, { ...red, kind: 'critical', eventKey: 'critical2' })
    expect(await drainPush(env, sender)).toBe(1)
    await notify(env, { ...red, level: 'green', kind: 'status', eventKey: 'normal' })
    expect(await drainPush(env, sender)).toBe(1)
    expect(await inbox(env, 7, 'LIVE')).toHaveLength(5)
  })
  it('mengantrekan tiga warna tes terpisah dan membatasi duplikasi warna yang sama',async()=>{
    await subscribe(env,7,'s1',makeSub('colors'))
    await pushTest(env,7,'s1','DEMO','green')
    await expect(pushTest(env,7,'s1','DEMO','green')).rejects.toMatchObject({status:429})
    await pushTest(env,7,'s1','DEMO','yellow')
    await pushTest(env,7,'s1','DEMO','red')
    expect(sql.prepare('SELECT level,title FROM notifications ORDER BY id').all()).toEqual([
      {level:'green',title:'🟢 NORMAL - SENTRA DEMO'},
      {level:'yellow',title:'🟡 PERHATIAN - SENTRA DEMO'},
      {level:'red',title:'🔴 KRITIS - SENTRA DEMO'}
    ])
    expect(sql.prepare("SELECT count(*) n FROM push_deliveries WHERE state='queued'").get()?.n).toBe(3)
  })
  it('merekam receipt service worker per percobaan dan menolak token kedaluwarsa',async()=>{
    await subscribe(env,7,'s1',makeSub('receipt'))
    await pushTest(env,7,'s1','DEMO')
    await drainPush(env,async()=>new Response(null,{status:201}))
    const token='R'.repeat(43)
    sql.prepare('UPDATE push_attempts SET receipt_hash=?').run(await digest(token))
    const received=Date.now()
    await recordPushReceipt(env,token,'displayed',null,received+5)
    await recordPushReceipt(env,token,'received',null,received)
    expect(sql.prepare('SELECT device_received_at,device_displayed_at FROM push_attempts').get()).toEqual({device_received_at:received,device_displayed_at:received+5})
    expect(sql.prepare('SELECT received_at,displayed_at,receipt_error FROM push_attempts').get()).toMatchObject({
      received_at:expect.any(Number),displayed_at:expect.any(Number),receipt_error:null
    })
    sql.prepare('UPDATE push_deliveries SET expires_at=?').run(Date.now()-1)
    await expect(recordPushReceipt(env,token,'displayed')).rejects.toMatchObject({status:404})
  })
  it('membatalkan pekerjaan tertunda saat perangkat berganti akun atau logout', async () => {
    const sub = makeSub('a')
    await subscribe(env, 7, 'old', sub)
    await pushTest(env, 7, 'old', 'LIVE')
    await subscribe(env, 8, 'new', sub)
    expect(await drainPush(env, vi.fn())).toBe(0)
    await pushTest(env, 8, 'new', 'LIVE')
    await unsubscribe(env, 8, 'new')
    expect(await drainPush(env, vi.fn())).toBe(0)
    expect(sql.prepare("SELECT count(*) n FROM push_deliveries WHERE state='revoked'").get()?.n).toBe(2)
  })
  it('mengulangi kegagalan sementara maksimal tiga kali mengikuti cooldown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await subscribe(env, 7, 's1', makeSub('a'))
    await pushTest(env, 7, 's1', 'DEMO')
    const sender = vi.fn(async () => new Response(null, { status: 503, headers: { 'Retry-After': '120' } }))
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 60_000)
    expect(await drainPush(env, sender)).toBe(0)
    vi.setSystemTime(Date.now() + 60_000)
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 120_000)
    expect(await drainPush(env, sender)).toBe(1)
    vi.setSystemTime(Date.now() + 180_000)
    expect(await drainPush(env, sender)).toBe(0)
    expect(sql.prepare('SELECT state,attempts FROM push_deliveries').get()).toMatchObject({ state: 'failed', attempts: 3 })
  })
  it('mencatat kelas error jaringan tanpa menyimpan pesan sensitif', async () => {
    await subscribe(env, 7, 's1', makeSub('network-error'))
    await pushTest(env, 7, 's1', 'DEMO')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sender = vi.fn(async () => { throw new TypeError('Fetch failed: https://push.example/network-error?token=secret-token') })
    await drainPush(env, sender as typeof fetch)
    expect(sql.prepare('SELECT state,http_status FROM push_deliveries').get()).toMatchObject({ state: 'retry', http_status: null })
    expect(sql.prepare('SELECT result FROM push_attempts').get()).toMatchObject({ result: 'request_error:provider:TypeError:Fetch failed: [url]' })
    expect(log).toHaveBeenCalledWith('SENTRA Web Push send failed', 'provider:TypeError', 'Fetch failed: [url]')
    expect(log).not.toHaveBeenCalledWith('SENTRA Web Push send failed', expect.stringContaining('secret-token'))
  })
})

