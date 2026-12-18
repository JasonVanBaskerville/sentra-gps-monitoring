import { defaultRules, haversine, MINUTE, trackingActive, wibDayStart } from './engine'
import type { Point, Rules, Schedule, Site, Status } from './engine'

export const scenarioIds = ['normal','not_departed','late_risk','late','outside','idle','wrong_yard','signal_loss','jump','recovery','custom'] as const
export type Scenario = typeof scenarioIds[number]
export interface Overrides {
  latitude?: number
  longitude?: number
  speed?: number
  accuracy?: number
  duration_minutes?: number
  idle_minutes?: number
  connected?: boolean
  site_id?: string
}
interface FrameInput {
  scenario: Scenario
  now: number
  schedule: Schedule
  sites: Site[]
  overrides?: Overrides
  seed?: number | string
  rules?: Partial<Rules>
}
export function scenarioMinute(scenario: Scenario, s: Schedule): number {
  switch (scenario) {
    case 'not_departed': return s.depart_by
    case 'late_risk': return s.work_start - 1
    case 'late': return s.work_start + 10
    case 'normal': case 'recovery': return s.work_start + 5
    default: return Math.min(s.work_end - 1, s.work_start + 60)
  }
}
export function expectedScenarioStatus(input: FrameInput): Status | null {
  const {scenario,now,schedule}=input
  if(!trackingActive(now,schedule))return 'inactive'
  const rules={...defaultRules,...input.rules},day=wibDayStart(now),minute=(now-day)/MINUTE
  const duration=input.overrides?.duration_minutes??input.overrides?.idle_minutes
  switch(scenario){
    case 'normal': case 'recovery': return 'green'
    case 'not_departed': return minute>=schedule.depart_by&&minute<schedule.work_start?'yellow':'green'
    case 'late_risk': return minute<schedule.work_start?'yellow':minute>schedule.work_start+schedule.tolerance?'red':'yellow'
    case 'late': return minute<=schedule.work_start?'green':minute>schedule.work_start+schedule.tolerance?'red':'yellow'
    case 'outside': {
      const minutes=duration??Math.max(rules.outside_yellow_min+1,10)
      return minutes>rules.outside_red_min?'red':minutes>rules.outside_yellow_min?'yellow':'green'
    }
    case 'idle': return (duration??rules.idle_min+5)>=rules.idle_min?'yellow':'green'
    case 'wrong_yard': return (duration??Math.max(rules.wrong_yard_min+1,10))>rules.wrong_yard_min?'yellow':'green'
    case 'signal_loss': {
      const minutes=duration??Math.max(rules.stale_yellow_min+1,10)
      return minutes>rules.stale_red_min?'red':minutes>rules.stale_yellow_min?'yellow':'green'
    }
    case 'jump': return 'yellow'
    case 'custom': return null
  }
}
function point(site: Pick<Site,'latitude' | 'longitude'>, timestamp: number, speed = 0): Point {
  return { latitude: site.latitude, longitude: site.longitude, timestamp, speed, accuracy: 6 }
}
function offset(site: Site, meters: number, angle: number) {
  return { latitude: site.latitude + meters * Math.sin(angle) / 111_320,
    longitude: site.longitude + meters * Math.cos(angle) / (111_320 * Math.cos(site.latitude * Math.PI / 180)) }
}
function along(a: Site, b: Site, ratio: number) {
  return { latitude: a.latitude + (b.latitude-a.latitude)*ratio, longitude: a.longitude + (b.longitude-a.longitude)*ratio }
}
function random(seed: string) {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619)
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}
export function scenarioFrame(input: FrameInput): { now: number; points: Point[] } {
  const {scenario, now, schedule, sites } = input
  const overrides = input.overrides ?? {}
  const rules = { ...defaultRules, ...input.rules }
  const yard = sites.find(s => s.id === schedule.yard_id)
  const mess = sites.find(s => s.id === schedule.mess_id)
  if (!yard || !mess || !trackingActive(now, schedule)) return { now, points: [] }
  const day = wibDayStart(now)
  const work = day + schedule.work_start * MINUTE
  const points: Point[] = []
  function stay(location: Pick<Site,'latitude' | 'longitude'>, duration: number) {
    const begin = Math.max(work, now - duration * MINUTE)
    // Sampel per menit memungkinkan pratinjau durasi tanpa menunggu cron.
    for (let t = begin; t < now; t += MINUTE) points.push(point(location, t))
    points.push(point(location, now))
  }
  switch (scenario) {
    case 'not_departed': case 'late': points.push(point(mess, now)); break
    case 'late_risk': points.push(point(along(mess, yard, .15), now, rules.eta_min_speed_kmh + 1)); break
    case 'outside': {
      const minutes = overrides.duration_minutes ?? Math.max(rules.outside_yellow_min + 1, 10)
      points.push(point(yard, Math.max(day + schedule.track_start * MINUTE, now - (minutes + 2) * MINUTE)))
      stay(offset(yard, yard.radius + 140, 0), minutes)
      break
    }
    case 'idle': {
      stay(yard, overrides.duration_minutes ?? overrides.idle_minutes ?? rules.idle_min + 5)
      break
    }
    case 'wrong_yard': {
      const wrong = sites.find(s => s.kind === 'yard' && s.id !== yard.id)
      if (!wrong) throw new Error('Skenario salah yard memerlukan dua yard.')
      const dwell = overrides.duration_minutes ?? Math.max(rules.wrong_yard_min + 1, 10)
      const travel = Math.max(2, Math.ceil(haversine(yard, wrong) / 1000 / 40 * 60))
      points.push(point(yard, now - (travel + dwell) * MINUTE))
      stay(wrong, dwell)
      break
    }
    case 'signal_loss': {
      const minutes = overrides.duration_minutes ?? Math.max(rules.stale_yellow_min + 1, 10)
      points.push(point(yard, now - minutes * MINUTE))
      break
    }
    case 'jump':
      points.push(point(yard, now - MINUTE), point(offset(yard, (rules.max_speed_kmh + 60) * 1000 / 60, 0), now))
      break
    case 'custom': {
      const chosen = sites.find(s => s.id === overrides.site_id) ?? yard
      if (overrides.connected === false) {
        const minutes = overrides.duration_minutes ?? overrides.idle_minutes ?? Math.max(rules.stale_yellow_min + 1, 10)
        points.push(point(chosen, now - minutes * MINUTE))
      } else if (overrides.duration_minutes || overrides.idle_minutes) {
        stay(chosen, overrides.duration_minutes ?? overrides.idle_minutes!)
      }
      else points.push(point(chosen, now))
      break
    }
    case 'recovery': stay(yard, overrides.duration_minutes ?? 2); break
    default: points.push(point(yard, now))
  }
  const adjusted = points.filter(p => trackingActive(p.timestamp, schedule)).map((p,index) => {
    const updated = { ...p }
    // Koordinat eksplisit mendeskripsikan kondisi target terakhir. Untuk
    // outside/wrong_yard, pertahankan sampel awal di yard penugasan sebagai
    // bukti kedatangan agar override tidak mengubah makna skenario.
    const coordinateOverride = !(scenario==='outside'||scenario==='wrong_yard') || index>0
    for (const key of ['speed','accuracy'] as const) {
      if (overrides[key] !== undefined) updated[key] = overrides[key]
    }
    if (coordinateOverride) for (const key of ['latitude','longitude'] as const) {
      if (overrides[key] !== undefined) updated[key] = overrides[key]
    }
    return updated
  })
  return { now, points: overrides.connected === false && scenario !== 'custom' ? adjusted.filter(p => p.timestamp < now) : adjusted }
}

/** Hasil acak stabil per hari dan pekerja. Seed pemanggil mencakup ID pekerja. */
export function autoPoint(input: {
  now: number; schedule: Schedule; sites: Site[]; seed: number | string; probability: number
}): Point | null {
  const { now, schedule, sites, seed, probability } = input
  const yard = sites.find(s => s.id === schedule.yard_id)
  const mess = sites.find(s => s.id === schedule.mess_id)
  if (!yard || !mess || !trackingActive(now, schedule)) return null
  const day = wibDayStart(now)
  const m = (now - day) / MINUTE
  const key = String(seed) + '/' + day
  const isAnomaly = random(key + '/enabled') < probability
  const scenario = isAnomaly ? Math.floor(random(key + '/type') * 7) : -1
  const depart = schedule.depart_by - 12 + Math.floor(random(key + '/depart') * 8) + (scenario === 0 ? 35 : 0)
  const arrive = Math.max(depart + 5, schedule.work_start - 8 + (scenario === 0 ? 35 : 0))
  if (m < depart) return point(mess, now)
  if (m < arrive) return point(along(mess, yard, (m - depart)/(arrive-depart)), now,
    Math.round(haversine(mess, yard) / 1000 / ((arrive-depart)/60) * 10)/10)
  const elapsed = m - schedule.work_start
  const activity = elapsed >= 20 && elapsed < 70
  if (activity) {
    if (scenario === 1) return point(offset(yard, yard.radius + 160, 0), now, 1)
    if (scenario === 2) return point(yard, now)
    if (scenario === 3) return null
    if (scenario === 4 && Math.floor(elapsed) % 8 === 0) return point(offset(yard, 15_000, 0), now)
    if (scenario === 5) return { ...point(yard, now), accuracy: 160 }
    if (scenario === 6) {
      const wrong = sites.find(s => s.kind === 'yard' && s.id !== yard.id)
      if (wrong) {
        const fraction = Math.min(1, (elapsed - 20) / 18, (70 - elapsed) / 18)
        return point(along(yard, wrong, fraction), now, fraction < 1 ? 35 : 0)
      }
    }
  }
  const angle = (m + random(key) * 60) * 0.35
  return point(offset(yard, Math.min(yard.radius * .55, 50), angle), now, 1)
}
