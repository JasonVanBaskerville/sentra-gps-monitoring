/** Waktu absolut selalu Unix milidetik. Jam jadwal menggunakan menit dalam WIB. */
export interface Point {
  latitude: number
  longitude: number
  timestamp: number
  speed: number
  accuracy: number
}
export interface Site {
  id: string
  kind: 'yard' | 'mess' | 'office' | 'restricted'
  latitude: number
  longitude: number
  radius: number
}
export interface Schedule {
  yard_id: string
  mess_id: string
  track_start: number
  work_start: number
  work_end: number
  depart_by: number
  tolerance: number
  days: number[]
  exempt?: boolean
  static_activity?: boolean
  break_start?: number
  break_end?: number
  excluded_dates?: string[]
}
export const defaultRules = {
  stale_yellow_min: 5, stale_red_min: 15,
  outside_yellow_min: 5, outside_red_min: 15,
  idle_radius_m: 20, idle_min: 30,
  wrong_yard_min: 5, restricted_min: 1, repeat_visits: 3,
  max_accuracy_m: 75, max_speed_kmh: 150,
  eta_min_speed_kmh: 5, eta_default_speed_kmh: 24,
}
export type Rules = typeof defaultRules
export type Status = 'green' | 'yellow' | 'red' | 'inactive'
export interface Finding {
  code: string
  severity: 'yellow' | 'red'
  reason: string
  recommendation: string
  since: number
}
export interface Evaluation {
  status: Status
  phase: string
  findings: Finding[]
}
export const MINUTE = 60_000
const DAY = 1440 * MINUTE
export function wibDayStart(now: number) {
  return Math.floor((now + 420 * MINUTE) / DAY) * DAY - 420 * MINUTE
}
export function trackingActive(now: number, schedule: Schedule): boolean {
  const day = new Date(now + 420 * MINUTE)
  const minute = (now - wibDayStart(now)) / MINUTE
  return schedule.days.includes(day.getUTCDay()) &&
    !schedule.excluded_dates?.includes(day.toISOString().slice(0, 10)) &&
    minute >= schedule.track_start && minute < schedule.work_end
}
type Coordinates = Pick<Point, 'latitude' | 'longitude'>
export function haversine(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180
  const sinLat = Math.sin((b.latitude - a.latitude) * rad / 2)
  const sinLon = Math.sin((b.longitude - a.longitude) * rad / 2)
  const h = sinLat ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * sinLon ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)))
}
function inside(p: Point, s: Site) { return haversine(p, s) <= s.radius }
// Titik yang bersinggungan dengan batas ketidakpastian tidak membuktikan keluar.
function clearlyOutside(p: Point, s: Site) { return haversine(p, s) > s.radius + p.accuracy }
export function aggregate(statuses: Status[]): Status {
  if (statuses.includes('red')) return 'red'
  if (statuses.includes('yellow')) return 'yellow'
  if (statuses.includes('green')) return 'green'
  return 'inactive'
}
export function evaluate(input: {
  now: number; schedule: Schedule; sites: Site[]; history: Point[]; rules?: Partial<Rules>
}): Evaluation {
  const { now, schedule, sites } = input
  if (!trackingActive(now, schedule)) return { status: 'inactive', phase: 'Monitoring tidak aktif', findings: [] }
  const rules = { ...defaultRules, ...input.rules }
  const day = wibDayStart(now)
  const start = day + schedule.track_start * MINUTE
  const work = day + schedule.work_start * MINUTE
  const yard = sites.find(s => s.id === schedule.yard_id && s.kind === 'yard')
  const mess = sites.find(s => s.id === schedule.mess_id && s.kind === 'mess')
  const history = input.history.filter(p => start <= p.timestamp && p.timestamp <= now).sort((a,b) => a.timestamp - b.timestamp)
  const findings: Finding[] = []
  const add = (code: string, severity: Finding['severity'], since: number, reason: string, recommendation: string) =>
    findings.push({ code, severity, since, reason, recommendation })
  const finish = (phase: string): Evaluation => ({
    status: findings.some(f => f.severity === 'red') ? 'red' : findings.length ? 'yellow' : 'green',
    phase, findings
  })
  const latestRaw = history.at(-1)
  const lastSignal = latestRaw?.timestamp ?? start
  const silence = (now - lastSignal) / MINUTE
  if (!latestRaw || silence > rules.stale_yellow_min) {
    add('signal_loss', silence > rules.stale_red_min ? 'red' : 'yellow', lastSignal,
      latestRaw ? `GPS belum memperbarui posisi selama ${Math.floor(silence)} menit.` : 'Belum ada posisi pada periode tracking ini.',
      'Periksa baterai dan koneksi perangkat, lalu konfirmasi posisi melalui koordinator.')
    return finish('Menunggu sinyal GPS')
  }
  if (!yard || !mess) {
    add('assignment', 'yellow', start, 'Geofence penugasan atau mess belum lengkap.', 'Lengkapi lokasi dan jadwal pekerja.')
    return finish('Penugasan belum lengkap')
  }
  // Bandingkan dengan posisi terakhir yang layak. Satu loncatan tidak mencemari titik berikutnya.
  const valid: Point[] = []
  let lastRejected = -Infinity
  let quality = ''
  for (const p of history) {
    const previous = valid.at(-1)
    const elapsed = previous ? (p.timestamp - previous.timestamp) / 3_600_000 : 0
    const distance = previous ? Math.max(0, haversine(previous, p) - previous.accuracy - p.accuracy) : 0
    const maxDistance = elapsed * rules.max_speed_kmh * 1000
    quality = p.accuracy > rules.max_accuracy_m ? 'accuracy' :
      p.speed > rules.max_speed_kmh || distance > maxDistance ? 'jump' : ''
    if (quality) lastRejected = p.timestamp
    else valid.push(p)
  }
  if (quality || !valid.length) {
    add(quality || 'accuracy', 'yellow', latestRaw.timestamp,
      quality === 'jump' ? 'Perpindahan atau kecepatan melebihi batas kewajaran GPS.' : `Akurasi GPS ±${latestRaw.accuracy} m melampaui batas.`,
      'Verifikasi perangkat dan tunggu sampel yang lebih akurat.')
    return finish('Kualitas GPS rendah')
  }
  const last = valid[valid.length - 1]
  const atYard = inside(last, yard)
  let phase = atYard ? 'Sudah tiba' : inside(last, mess) ? 'Belum berangkat' : 'Sedang perjalanan'
  if (schedule.exempt) return finish('Berizin')
  const arrived = valid.find(p => inside(p, yard))
  const depart = day + schedule.depart_by * MINUTE
  if (now < work && !arrived) {
    if (now >= depart && inside(last, mess)) {
      add('not_departed', 'yellow', depart, 'Posisi masih di mess sesudah batas keberangkatan.', 'Konfirmasi kesiapan keberangkatan.')
    }
    const speed = last.speed >= rules.eta_min_speed_kmh ? last.speed : rules.eta_default_speed_kmh
    const remaining = Math.max(0, haversine(last, yard) - yard.radius)
    const travelMinutes = remaining / 1000 / Math.max(1, speed) * 60
    if (now + travelMinutes * MINUTE > work) {
      phase = 'Berisiko terlambat'
      add('late_risk', 'yellow', last.timestamp, `Estimasi sederhana perjalanan ${Math.ceil(travelMinutes)} menit melewati jam masuk.`,
        'Konfirmasi kemajuan perjalanan. Estimasi memakai jarak dan kecepatan GPS.')
    }
  }
  if (!arrived && now > work) {
    phase = 'Terlambat aktual'
    add('late', now > work + schedule.tolerance * MINUTE ? 'red' : 'yellow', work,
      'Belum ada bukti tiba di yard tujuan sesudah jam masuk.', 'Hubungi koordinator untuk memeriksa kedatangan dan izin.')
  }
  if (now < work) return finish(phase)
  // Durasi hanya dihitung pada rangkaian observasi kerja yang segar dan berurutan.
  const segment: Point[] = []
  for (let i = valid.length - 1; i >= 0; i--) {
    const p = valid[i]
    if (p.timestamp < work || p.timestamp <= lastRejected) break
    if (i + 1 < valid.length && valid[i+1].timestamp - p.timestamp > rules.stale_yellow_min * MINUTE) break
    segment.push(p)
  }
  function duration(predicate: (p: Point) => boolean) {
    let since = last.timestamp
    for (const point of segment) {
      if (!predicate(point)) break
      since = point.timestamp
    }
    return { since, minutes: (last.timestamp - since) / MINUTE }
  }
  if (arrived && clearlyOutside(last, yard)) {
    const outside = duration(p => p.timestamp >= arrived.timestamp && clearlyOutside(p, yard))
    phase = 'Di luar yard'
    if (outside.minutes > rules.outside_yellow_min) {
      add('outside', outside.minutes > rules.outside_red_min ? 'red' : 'yellow', outside.since,
        `Terpantau di luar yard selama ${Math.floor(outside.minutes)} menit.`, 'Periksa izin keluar dan penugasan lapangan.')
    }
  }
  const wrong = sites.find(s => s.kind === 'yard' && s.id !== yard.id && inside(last, s))
  if (wrong) {
    const stay = duration(p => inside(p, wrong))
    if (stay.minutes > rules.wrong_yard_min) add('wrong_yard','yellow',stay.since,'Posisi berulang terdeteksi di yard lain.','Periksa perubahan penugasan dengan koordinator.')
  }
  const restricted = sites.find(s => s.kind === 'restricted' && inside(last, s))
  if (restricted) {
    const stay = duration(p => inside(p, restricted))
    if (stay.minutes >= rules.restricted_min) add('restricted','yellow',stay.since,'Posisi terdeteksi di area terbatas.','Verifikasi izin akses dan akurasi batas area.')
  }
  const inBreak = (p: Point) => schedule.break_start !== undefined && schedule.break_end !== undefined &&
    (p.timestamp - day) / MINUTE >= schedule.break_start && (p.timestamp - day) / MINUTE < schedule.break_end
  if (!schedule.static_activity && !inBreak(last)) {
    const idle = duration(p => !inBreak(p) && haversine(p, last) <= rules.idle_radius_m)
    if (idle.minutes >= rules.idle_min) add('idle','yellow',idle.since,
      `Posisi dalam radius ${rules.idle_radius_m} m selama ${Math.floor(idle.minutes)} menit.`, 'Konfirmasi aktivitas statis, jadwal istirahat, atau status perangkat.')
  }
  if (wrong) {
    // Satu kunjungan memerlukan dua sampel. Sampel di pinggir geofence tidak memutus kunjungan.
    let entered = false, count = 0, consecutive = 0, since = last.timestamp
    for (const p of segment.slice().reverse()) {
      if (inside(p, wrong)) {
        consecutive++
        if (!entered && consecutive >= 2) {
          if (count === 0) since = p.timestamp
          count++; entered = true
        }
      } else if (clearlyOutside(p, wrong)) { entered = false; consecutive = 0 }
    }
    if (count >= rules.repeat_visits) add('repeat','yellow',since,`Terdeteksi ${count} kunjungan ke yard di luar penugasan.`, 'Tinjau histori rute dan konfirmasi pekerjaan yang dijadwalkan.')
  }
  return finish(phase)
}
