import { describe, expect, it } from 'vitest'
import { aggregate, defaultRules, evaluate, haversine, MINUTE, trackingActive, wibDayStart } from '../worker/engine'
import type { Point, Schedule, Site } from '../worker/engine'
import { autoPoint, expectedScenarioStatus, scenarioFrame, scenarioMinute } from '../worker/scenarios'
import type { Scenario } from '../worker/scenarios'

const start = Date.parse('2026-12-14T00:00:00+07:00') // Senin
const at = (minute: number) => start + minute * MINUTE
const sites: Site[] = [
  { id:'yard', kind:'yard', latitude:-6.18, longitude:106.94, radius:120 },
  { id:'other', kind:'yard', latitude:-6.18, longitude:106.946, radius:120 },
  { id:'mess', kind:'mess', latitude:-6.20, longitude:106.86, radius:120 },
  { id:'private', kind:'restricted', latitude:-6.186, longitude:106.94, radius:80 }
]
const schedule: Schedule = {
  yard_id:'yard',mess_id:'mess',days:[1,2,3,4,5],depart_by:425,
  track_start:360,work_start:480,work_end:1020,tolerance:15,break_start:720,break_end:780
}
function point(minute: number, site = sites[0], extras: Partial<Point> = {}): Point {
  return { latitude:site.latitude,longitude:site.longitude,timestamp:at(minute),speed:0,accuracy:5,...extras }
}
function inspect(minute: number, history: Point[], overrides: Partial<Schedule> = {}) {
  return evaluate({now:at(minute),sites,schedule:{...schedule,...overrides},history})
}
function dwell(begin: number,end: number,site = sites[0]) {
  return Array.from({length:end-begin+1},(_,i)=>point(begin+i,site))
}
function preset(id: Scenario) {
  const minute = scenarioMinute(id,schedule)
  const {points} = scenarioFrame({scenario:id,now:at(minute),schedule,sites})
  return inspect(minute,points)
}
describe('jadwal, data dan waktu WIB',()=>{
  it('menggunakan tanggal WIB tanpa timezone mesin',()=>{
    expect(wibDayStart(Date.parse('2026-12-13T18:00:00Z'))).toBe(start)
  })
  it.each([[359.99,false],[360,true],[479.99,true],[480,true],[1019.99,true],[1020,false]])('pada menit %d aktif = %s',(m,on)=>{
    expect(trackingActive(at(Number(m)),schedule)).toBe(on)
  })
  it('menghormati hari, tanggal libur dan akhir kerja yang diubah',()=>{
    expect(trackingActive(at(600+1440*5),schedule)).toBe(false)
    expect(inspect(600,[],{excluded_dates:['2026-12-14']}).status).toBe('inactive')
    expect(inspect(750,[],{work_end:750}).status).toBe('inactive')
  })
  it('tidak mengumpulkan posisi di luar tracking',()=>{
    for (const now of [at(359),at(1020)]) {
      expect(scenarioFrame({now,schedule,sites,scenario:'idle'}).points).toEqual([])
      expect(autoPoint({now,schedule,sites,seed:1,probability:0})).toBeNull()
    }
  })
  it('mengabaikan data hari sebelumnya dan titik masa depan',()=>{
    expect(inspect(360,[point(-300),point(361)]).status).toBe('yellow')
  })
  it('data hilang sejak awal shift tidak pernah normal',()=>{
    expect(inspect(360,[]).status).toBe('yellow')
    expect(inspect(376,[]).status).toBe('red')
  })
  it('menghitung jarak geodesik dan geofence',()=>{
    expect(haversine(sites[0],sites[0])).toBe(0)
    expect(haversine({latitude:0,longitude:0},{latitude:0,longitude:1})/1000).toBeCloseTo(111.195,2)
    expect(inspect(500,[point(500,sites[0],{latitude:sites[0].latitude+.0005})]).phase).toBe('Sudah tiba')
  })
  it('data stale batas >5 lalu >15 menit dan segar lagi',()=>{
    const positions=[point(480)]
    expect(inspect(485,positions).status).toBe('green')
    expect(inspect(485.01,positions).status).toBe('yellow')
    expect(inspect(495,positions).status).toBe('yellow')
    expect(inspect(495.01,positions).status).toBe('red')
    expect(inspect(496,[...positions,point(496)]).status).toBe('green')
  })
  it('hilangnya geofence memerlukan pembenahan penugasan',()=>{
    expect(inspect(480,[point(480)],{yard_id:'unknown'}).findings[0].code).toBe('assignment')
  })
})
describe('kedatangan, pergerakan dan bukti',()=>{
  it('menunda notifikasi keberangkatan sampai batas jadwal',()=>{
    expect(inspect(424,[point(424,sites[2])]).findings).toHaveLength(0)
    expect(inspect(425,[point(425,sites[2])]).findings.map(f=>f.code)).toContain('not_departed')
  })
  it('estimasi sebelum 08.00 tidak menghasilkan terlambat aktual',()=>{
    const result=preset('late_risk')
    expect(result.phase).toBe('Berisiko terlambat')
    expect(result.findings.map(f=>f.code)).toEqual(['late_risk'])
  })
  it.each([[480,undefined],[480.01,'yellow'],[495,'yellow'],[495.01,'red']])('aturan terlambat pada menit %s',(m,severity)=>{
    const minute=Number(m)
    const result=inspect(minute,[point(minute,sites[2])])
    expect(result.findings.find(f=>f.code==='late')?.severity).toBe(severity)
  })
  it('memakai toleransi per pekerja',()=>{
    expect(inspect(500,[point(500,sites[2])],{tolerance:30}).status).toBe('yellow')
  })
  it('keluar yard setelah tiba memerlukan >5 atau >15 menit bukti berurutan',()=>{
    const out=sites[3]
    for (const [n,severity] of [[5,undefined],[6,'yellow'],[10,'yellow'],[15,'yellow'],[16,'red']] as const) {
      const r=inspect(500+n,[point(498),...dwell(500,500+n,out)])
      expect(r.findings.find(f=>f.code==='outside')?.severity).toBe(severity)
      expect(r.findings.find(f=>f.code==='late')).toBeUndefined()
    }
  })
  it('tidak menyimpulkan keluar dari ketidakpastian di batas geofence',()=>{
    const edge={...sites[0],latitude:sites[0].latitude+.0011}
    expect(inspect(510,[point(495),...dwell(500,510,edge)]).findings).toEqual([])
  })
  it('satu sampel, celah sinyal, dan durasi sebelum kerja tidak cukup bukti diam',()=>{
    expect(inspect(530,[point(490),point(530)]).findings).toEqual([])
    expect(inspect(485,dwell(455,485)).findings).toEqual([])
    expect(inspect(529,dwell(500,529)).findings).toEqual([])
    expect(inspect(530,dwell(500,530)).findings[0].code).toBe('idle')
  })
  it('istirahat, aktivitas statis dan izin mencegah tuduhan berbasis posisi',()=>{
    expect(inspect(730,dwell(700,730)).findings).toEqual([])
    expect(inspect(785,dwell(755,785)).findings).toEqual([])
    expect(inspect(530,dwell(500,530),{static_activity:true}).findings).toEqual([])
    expect(inspect(530,[point(530,sites[2])],{exempt:true}).findings).toEqual([])
    expect(inspect(530,[],{exempt:true}).status).toBe('red')
  })
  it('mengukur radius gerak aktual',()=>{
    const walk=dwell(500,535).map((p,i)=>({...p,longitude:p.longitude+i*.00001}))
    expect(inspect(535,walk).findings).toEqual([])
  })
  it('salah yard setelah >5 menit, area terbatas perlu konfirmasi berulang',()=>{
    expect(inspect(505,[point(497),...dwell(500,505,sites[1])]).findings.map(f=>f.code)).not.toContain('wrong_yard')
    expect(inspect(506,[point(497),...dwell(500,506,sites[1])]).findings.map(f=>f.code)).toContain('wrong_yard')
    expect(inspect(510,[point(497),...dwell(500,510,sites[1])]).findings.find(f=>f.code==='wrong_yard')?.severity).toBe('yellow')
    expect(inspect(501,[point(498),...dwell(500,501,sites[3])]).findings.map(f=>f.code)).toContain('restricted')
  })
  it('mendeteksi tiga kunjungan berulang, memerlukan dua observasi per kunjungan',()=>{
    const p=[point(495)]
    for (let m=500;m<=511;m++) p.push(point(m,m%4<2 ? sites[0] : sites[1]))
    expect(inspect(510,p).findings.map(f=>f.code)).not.toContain('repeat')
    expect(inspect(511,p).findings.map(f=>f.code)).toContain('repeat')
  })
  it('anomali akurasi dan loncatan ditandai sebagai kualitas saja dan pulih',()=>{
    const poor=inspect(502,[point(500),point(502,sites[2],{accuracy:150})])
    expect(poor.findings.map(f=>f.code)).toEqual(['accuracy'])
    const series=[point(500),point(501,sites[2])]
    expect(inspect(501,series).findings.map(f=>f.code)).toEqual(['jump'])
    expect(inspect(501,[point(501),point(501,sites[2])]).findings.map(f=>f.code)).toEqual(['jump'])
    expect(inspect(502,[...series,point(502)]).status).toBe('green')
  })
  it('ambang admin mempengaruhi evaluasi serta urutan masukan bebas',()=>{
    const result=evaluate({now:at(502),schedule,sites,history:[point(502),point(500),point(501)],rules:{idle_min:2}})
    expect(result.findings).toMatchObject([{code:'idle',since:at(500)}])
  })
  it('merah mengungguli kuning dan jadwal nonaktif',()=>{
    expect(aggregate(['inactive','green','red','yellow'])).toBe('red')
    expect(aggregate(['inactive','yellow','green'])).toBe('yellow')
    expect(aggregate([])).toBe('inactive')
  })
})
describe('simulator',()=>{
  it.each([
    ['normal','green',undefined],['not_departed','yellow','not_departed'],['late_risk','yellow','late_risk'],
    ['late','yellow','late'],['outside','yellow','outside'],['idle','yellow','idle'],['wrong_yard','yellow','wrong_yard'],
    ['signal_loss','yellow','signal_loss'],['jump','yellow','jump'],['recovery','green',undefined]
  ] as const)('skenario %s memakai engine yang sama',(id,status,code)=>{
    const result=preset(id)
    expect(result.status).toBe(status)
    if(code) expect(result.findings.map(f=>f.code)).toContain(code)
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
  ] as const)('expected dan aktual konsisten untuk %s pada menit %d',(scenario,minute,overrides,expected)=>{
    const now=at(minute)
    const frame=scenarioFrame({scenario,now,schedule,sites,overrides})
    const actual=evaluate({now,schedule,sites,history:frame.points}).status
    expect(expectedScenarioStatus({scenario,now,schedule,sites,overrides})).toBe(expected)
    expect(actual).toBe(expected)
  })
  it('menerima nilai manual dan kondisi koneksi',()=>{
    const input = {scenario:'custom' as const,now:at(540),schedule,sites}
    const custom = scenarioFrame({...input,overrides:{site_id:'other',latitude:-6.25,speed:12,accuracy:20,idle_minutes:3}})
    expect(custom.points).toHaveLength(4)
    expect(custom.points.at(-1)).toMatchObject({latitude:-6.25,longitude:sites[1].longitude,speed:12,accuracy:20})
    const offline = scenarioFrame({...input,overrides:{connected:false}})
    expect(inspect(540,offline.points).findings[0].code).toBe('signal_loss')
  })
  it('override koordinat outside dan wrong_yard mempertahankan sampel kedatangan',()=>{
    const outside=scenarioFrame({scenario:'outside',now:at(570),schedule,sites,overrides:{latitude:-6.177,longitude:106.948,speed:5,accuracy:5,duration_minutes:10}})
    expect(outside.points[0].latitude).toBe(sites[0].latitude)
    expect(outside.points.at(-1)).toMatchObject({latitude:-6.177,longitude:106.948})
    expect(evaluate({now:at(570),schedule,sites,history:outside.points}).findings.map(f=>f.code)).not.toContain('late')
    const wrongSchedule={...schedule,yard_id:'yard'}
    const wrong=scenarioFrame({scenario:'wrong_yard',now:at(660),schedule:wrongSchedule,sites,overrides:{latitude:sites[1].latitude,longitude:sites[1].longitude,speed:5,accuracy:5,duration_minutes:10}})
    expect(wrong.points[0].latitude).toBe(sites[0].latitude)
    expect(evaluate({now:at(660),schedule:wrongSchedule,sites,history:wrong.points}).findings.map(f=>f.code)).toContain('wrong_yard')
    expect(evaluate({now:at(660),schedule:wrongSchedule,sites,history:wrong.points}).findings.map(f=>f.code)).not.toContain('late')
  })
  it('otomatis dengan seed stabil dan probabilitas nol menghasilkan rute realistis',()=>{
    const input={schedule,sites,seed:'233/A',probability:0}
    const history:Point[]=[]
    for (let m=360;m<=660;m++) {
      const sample=autoPoint({...input,now:at(m)})
      expect(sample).toEqual(autoPoint({...input,now:at(m)}))
      expect(sample).not.toBeNull()
      history.push(sample!)
      expect(inspect(m,history).status).toBe('green')
    }
    expect(history[0].longitude).toBe(sites[2].longitude)
    expect(haversine(history[history.length-1],sites[0])).toBeLessThan(sites[0].radius)
  })
  it('probabilitas 100% memunculkan beberapa jenis perilaku yang dapat diulang',()=>{
    const unique=new Set<string>()
    for (let seed=0;seed<30;seed++) {
      const p=autoPoint({now:at(520),schedule,sites,seed,probability:1})
      unique.add(p ? [p.latitude,p.longitude,p.accuracy].join('/') : 'offline')
    }
    expect(unique.size).toBeGreaterThan(3)
    expect(defaultRules.stale_red_min).toBe(15)
  })
})
