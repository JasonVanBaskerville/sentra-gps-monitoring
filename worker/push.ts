import { buildPushPayload, type PushSubscription as Subscription } from '@block65/webcrypto-web-push'
import { digest, requireValue } from './common'

export interface PushEnv {
  DB: D1Database
  VAPID_SUBJECT?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
}
type Id = string | number
type Dataset = 'DEMO' | 'LIVE'
type Level = 'green' | 'yellow' | 'red' | 'inactive'
interface Notice {
  dataset: Dataset
  eventKey: string
  level: Level
  kind: 'status' | 'critical' | 'reminder'
  at?: number
  processingStartedAt?: number
  anomalyId?: Id
}

export class PushError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function pushConfig(env: PushEnv) {
  const enabled = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT)
  return { enabled, publicKey: enabled ? env.VAPID_PUBLIC_KEY : null }
}

const providers = ['push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']
export function allowedEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false
  try {
    const url = new URL(endpoint)
    const provider = url.hostname === 'fcm.googleapis.com' || providers.some(domain =>
      url.hostname === domain || url.hostname.endsWith('.' + domain))
    return provider && url.protocol === 'https:' && !url.username && !url.password &&
      !url.port && !url.hash && url.pathname.length > 1
  } catch { return false }
}

function readKey(value: unknown, length: number) {
  if (typeof value !== 'string' || !/^[\w-]+={0,2}$/.test(value) || value.length > 95) return null
  try {
    const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
    return raw.length === length ? Uint8Array.from(raw, c => c.charCodeAt(0)) : null
  } catch { return null }
}
export async function validSubscription(input: unknown): Promise<Subscription> {
  if (!input || typeof input !== 'object') throw new PushError(400, 'Langganan push tidak valid.')
  const sub = input as Partial<Subscription>
  const point = readKey(sub.keys?.p256dh, 65)
  if (!allowedEndpoint(sub.endpoint) || !sub.keys || !readKey(sub.keys.auth, 16) || point?.[0] !== 4) {
    throw new PushError(400, 'Alamat layanan atau kunci perangkat tidak valid.')
  }
  try {
    await crypto.subtle.importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  } catch { throw new PushError(400, 'Kunci publik perangkat tidak valid.') }
  return { endpoint: sub.endpoint, keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh }, expirationTime: null }
}

export async function subscribe(env: PushEnv, userId: Id, sessionId: Id, input: unknown) {
  if (!pushConfig(env).enabled) throw new PushError(503, 'Kunci Web Push belum dikonfigurasi.')
  const sub = await validSubscription(input)
  const user = String(userId), session = String(sessionId)
  // A new account, rotated browser key or replacement endpoint revokes pending deliveries atomically.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM push_subscriptions WHERE (endpoint=? OR (user_id=? AND session_id=?)) AND (user_id!=? OR session_id!=? OR endpoint!=? OR auth!=? OR p256dh!=?)')
      .bind(sub.endpoint, user, session, user, session, sub.endpoint, sub.keys.auth, sub.keys.p256dh),
    env.DB.prepare('INSERT INTO push_subscriptions(user_id,session_id,endpoint,p256dh,auth,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET updated_at=excluded.updated_at')
      .bind(user, session, sub.endpoint, sub.keys.p256dh, sub.keys.auth, Date.now())
  ])
  return { subscribed: true }
}
export async function unsubscribe(env: PushEnv, userId: Id, sessionId: Id) {
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND session_id=?')
    .bind(String(userId), String(sessionId)).run()
  return { subscribed: false }
}
const copy: Record<Level, [string, string]> = {
  green: ['🟢 NORMAL', 'Tidak ada anomali aktif.'],
  yellow: ['🟡 PERHATIAN', 'Ada kondisi yang memerlukan pemeriksaan. Buka monitoring.'],
  red: ['🔴 KRITIS', 'Terdapat anomali prioritas tinggi. Segera periksa monitoring.'],
  inactive: ['⚪ MONITORING TIDAK AKTIF', 'Periode pemantauan telah berakhir.']
}
// May be included in the same D1 batch as the persisted transition that originated it.
export function notificationStatement(env: PushEnv, notice: Notice) {
  const now = Date.now()
  const [title, message] = copy[notice.level]
  const params = new URLSearchParams({ dataset: notice.dataset, detail: '1' })
  if (notice.anomalyId !== undefined) params.set('anomaly', String(notice.anomalyId))
  const body = notice.kind === 'reminder' ? 'Peringatan kritis masih memerlukan tindak lanjut.' : message
  return env.DB.prepare('INSERT INTO notifications(dataset,event_key,kind,level,title,body,url,created_at,event_at,processing_started_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(dataset,event_key) DO NOTHING')
    .bind(notice.dataset, notice.eventKey, notice.kind, notice.level, title + ' - SENTRA ' + notice.dataset, body, '/?' + params, now, notice.at ?? now, notice.processingStartedAt ?? null)
}
export async function notify(env: PushEnv, notice: Notice) {
  return notificationStatement(env, notice).run()
}
export async function pushTest(env: PushEnv, userId: Id, sessionId: Id, dataset: Dataset, level: Exclude<Level,'inactive'>='green') {
  if (!pushConfig(env).enabled) throw new PushError(503, 'Kunci Web Push belum dikonfigurasi.')
  const now = Date.now(), user = String(userId), session = String(sessionId)
  const [label] = copy[level]
  const result = await env.DB.prepare(`
    INSERT INTO notifications(dataset,event_key,kind,level,title,body,url,target_user,target_session,created_at,event_at)
    SELECT ?,?,'test',?,?,?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id=? AND session_id=?)
      AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind='test' AND target_session=? AND level=? AND created_at>?)
    RETURNING id`).bind(dataset, crypto.randomUUID(), level, label + ' - SENTRA ' + dataset,
      'Uji notifikasi ' + label + '. Buka monitoring.', '/?detail=1&dataset=' + dataset, user, session, now, now,
      user, session, session, level, now - 60_000).first<{ id: number }>()
  if (!result) {
    const exists = await env.DB.prepare('SELECT 1 FROM push_subscriptions WHERE user_id=? AND session_id=?').bind(user, session).first()
    if (!exists) throw new PushError(409, 'Aktifkan notifikasi pada perangkat ini terlebih dahulu.')
    throw new PushError(429, 'Tunggu satu menit sebelum menguji status ini kembali.')
  }
  return { queued: true, id: result.id }
}
export async function pushDiagnostics(env:PushEnv){
  return (await env.DB.prepare(`
    WITH latest_delivery AS (
      SELECT d.id,d.subscription_id,d.state,d.http_status,d.attempts,d.updated_at,
        row_number() OVER(PARTITION BY d.subscription_id ORDER BY d.id DESC) AS seq
      FROM push_deliveries d WHERE d.subscription_id IS NOT NULL
    ), latest_receipt AS (
      SELECT p.delivery_id,p.received_at,p.displayed_at,p.receipt_error,
        row_number() OVER(PARTITION BY p.delivery_id ORDER BY p.attempt DESC) AS seq
      FROM push_attempts p JOIN push_deliveries d ON d.id=p.delivery_id
      WHERE d.subscription_id IS NOT NULL
    )
    SELECT s.id AS device_id,u.username,s.updated_at AS subscribed_at,
      d.state AS delivery_state,d.http_status,d.attempts,d.updated_at AS delivery_updated_at,
      CASE WHEN r.displayed_at IS NOT NULL THEN 'displayed'
        WHEN r.received_at IS NOT NULL THEN 'received' ELSE NULL END AS service_worker_status,
      r.receipt_error
    FROM push_subscriptions s JOIN users u ON u.id=s.user_id
    LEFT JOIN latest_delivery d ON d.subscription_id=s.id AND d.seq=1
    LEFT JOIN latest_receipt r ON r.delivery_id=d.id AND r.seq=1
    ORDER BY s.updated_at DESC LIMIT 100`).all()).results
}
export async function inbox(env: PushEnv, userId: Id, dataset: Dataset) {
  const { results } = await env.DB.prepare(`
    SELECT n.id,n.kind,n.level,n.title,n.body,n.url,n.created_at,n.event_at,
    CASE
      WHEN EXISTS (SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id AND d.user_id=? AND d.state='accepted') THEN 'Diterima layanan push · perangkat belum terverifikasi'
      WHEN EXISTS (SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id AND d.user_id=? AND d.state IN ('queued','retry','sending')) THEN 'Dalam antrean pengiriman'
      WHEN EXISTS (SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id AND d.user_id=?) THEN 'Pengiriman berakhir tanpa konfirmasi layanan'
      ELSE 'Inbox aplikasi' END AS delivery
    FROM notifications n WHERE n.dataset=? AND (n.target_user IS NULL OR n.target_user=?)
    ORDER BY n.id DESC LIMIT 80`).bind(String(userId), String(userId), String(userId), dataset, String(userId)).all()
  return results
}

interface Job {
  id: number
  notification_id: number
  subscription_id: number
  endpoint: string
  p256dh: string
  auth: string
  title: string
  body: string
  url: string
  level: Level
  kind: string
  attempts: number
  expires_at: number
}
export async function drainPush(env: PushEnv, sender: typeof fetch = fetch) {
  if (!pushConfig(env).enabled) return 0
  const started = Date.now()
  let sent = 0
  // Batasi subrequest dan sisakan waktu untuk menyimpan hasil batch terakhir.
  for (let batch = 0; batch < 3; batch++) {
    const count = await sendDueBatch(env, sender)
    sent += count
    if (count < 3 || Date.now() - started >= 15_000) break
  }
  return sent
}
async function sendDueBatch(env: PushEnv, sender: typeof fetch) {
  const now = Date.now(), token = crypto.randomUUID()
  const db = env.DB
  const [,, selection] = await db.batch([
    db.prepare(`UPDATE push_deliveries SET state='expired',updated_at=?,claimed_by=NULL
      WHERE state IN ('queued','retry','sending') AND due_at<=? AND (expires_at<=? OR attempts>=3)`).bind(now, now, now),
    db.prepare(`UPDATE push_deliveries SET state='sending',claimed_by=?,due_at=?,updated_at=?,attempts=attempts+1
      WHERE id IN (SELECT id FROM push_deliveries WHERE state IN ('queued','retry','sending') AND due_at<=? AND expires_at>? AND attempts<3 ORDER BY due_at,id LIMIT 3)`)
      .bind(token, now + 120_000, now, now, now),
    db.prepare(`SELECT d.id,d.notification_id,d.subscription_id,d.attempts,d.expires_at,s.endpoint,s.auth,s.p256dh,n.title,n.body,n.level,n.kind,n.url
      FROM push_deliveries d JOIN push_subscriptions s ON s.id=d.subscription_id JOIN notifications n ON n.id=d.notification_id WHERE d.claimed_by=?`).bind(token)
  ])
  const jobs = selection.results as unknown as Job[]
  await Promise.all(jobs.map(async job => {
    let status: number | null = null
    let state = 'failed'
    let errorCode: string | null = null
    let stage = 'validate'
    let retryAfter = 0
    let diagnostic = ''
    const receiptTokenBytes = crypto.getRandomValues(new Uint8Array(32))
    const receiptToken = btoa(String.fromCharCode(...receiptTokenBytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
    const receiptHash = await digest(receiptToken)
    await db.prepare('UPDATE push_attempts SET receipt_hash=? WHERE delivery_id=? AND attempt=?')
      .bind(receiptHash,job.id,job.attempts).run()
    try {
      if (!allowedEndpoint(job.endpoint)) throw new Error('Invalid provider')
      stage = 'payload'
      const request = await buildPushPayload({
        data: { title: job.title, body: job.body, url: job.url, tag: 'sentra-' + job.notification_id, receipt:receiptToken },
        options: {
          ttl: Math.max(1, Math.floor((job.expires_at - Date.now()) / 1000)),
          urgency: (job.kind === 'status' && job.level === 'green') || job.level === 'yellow' || job.level === 'red' ? 'high' : 'normal'
        }
      }, { endpoint: job.endpoint, expirationTime: null, keys: { auth: job.auth, p256dh: job.p256dh } },
      { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY })
      stage = 'provider'
      const result = await sender(job.endpoint, { ...request, redirect: 'error', signal: AbortSignal.timeout(8000) })
      status = result.status
      if (result.ok) state = 'accepted'
      else if (status === 404 || status === 410) state = 'invalid'
      else if (status === 429 || status === 408 || status >= 500) state = 'retry'
      const rawDelay = result.headers.get('Retry-After')
      if (rawDelay) {
        const seconds = Number(rawDelay)
        retryAfter = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(rawDelay) - Date.now()
        if (!Number.isFinite(retryAfter)) retryAfter = 0
      }
      await result.body?.cancel()
    } catch (error) {
      state = 'retry'
      errorCode = stage + ':' + (error instanceof Error ? error.name : 'UnknownError')
      diagnostic = (error instanceof Error ? error.message : 'Unknown error')
        .replaceAll(job.endpoint, '[endpoint]')
        .replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
        .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
        .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]')
        .replace(/[\r\n\t]/g, ' ')
        .slice(0, 160)
      console.error('SENTRA Web Push send failed', errorCode, diagnostic)
    }
    if (state === 'retry' && job.attempts >= 3) state = 'failed'
    const finished = Date.now()
    const next = Math.min(job.expires_at, finished + Math.max(job.attempts * 60_000, retryAfter))
    const finish = db.prepare('UPDATE push_deliveries SET state=?,http_status=?,updated_at=?,due_at=?,claimed_by=NULL WHERE id=? AND claimed_by=?')
      .bind(state, status, finished, next, job.id, token)
    if (state === 'invalid') {
      await db.batch([finish, db.prepare("DELETE FROM push_subscriptions WHERE id=? AND endpoint=? AND auth=? AND EXISTS(SELECT 1 FROM push_deliveries WHERE id=? AND state='invalid')")
        .bind(job.subscription_id, job.endpoint, job.auth, job.id)])
    } else if (errorCode) {
      await db.batch([
        finish,
        db.prepare('UPDATE push_attempts SET result=? WHERE delivery_id=? AND attempt=?')
          .bind('request_error:' + errorCode + ':' + diagnostic, job.id, job.attempts)
      ])
    } else await finish.run()
  }))
  return jobs.length
}
export async function recordPushReceipt(env:PushEnv,token:string,phase:'received'|'displayed'|'error',error:string|null=null,deviceAt:number|null=null){
  const now=Date.now(),hash=await digest(token)
  const result=await env.DB.prepare(`UPDATE push_attempts SET
    received_at=CASE WHEN ? IN ('received','displayed','error') THEN COALESCE(received_at,?) ELSE received_at END,
    displayed_at=CASE WHEN ?='displayed' THEN COALESCE(displayed_at,?) ELSE displayed_at END,
    device_received_at=CASE WHEN ?='received' THEN COALESCE(device_received_at,?) ELSE device_received_at END,
    device_displayed_at=CASE WHEN ?='displayed' THEN COALESCE(device_displayed_at,?) ELSE device_displayed_at END,
    receipt_error=CASE WHEN ?='error' THEN ? ELSE receipt_error END
    WHERE receipt_hash=? AND EXISTS(
      SELECT 1 FROM push_deliveries d WHERE d.id=push_attempts.delivery_id AND d.expires_at>?
    )`).bind(phase,now,phase,now,phase,deviceAt,phase,deviceAt,phase,error,hash,now).run()
  requireValue(result.meta.changes>0,'Tanda terima push tidak valid atau sudah kedaluwarsa.',404)
  return {recorded:true}
}

