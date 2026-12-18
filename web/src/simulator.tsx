import {useEffect,useState} from 'react'
import {Clock3,Play,Pause,Square,RotateCcw,Send,RadioTower,Settings2,BellRing,RefreshCw} from 'lucide-react'
import {Busy,Empty,Err,Message,Pill} from './common'
import {useData} from './data'
import {Field,Num,SaveForm} from './configuration'
import {type Call,type Sim,type Worker,type Site,type Summary,type Schedule,type Anomaly,type Severity,formatDate,scenarioNames,wibInput,wibEpoch,toTime} from './model'
const stateLabels={stopped:'Berhenti',paused:'Dijeda',running:'Berjalan'}
type PushDiagnostic={device_id:number;username:string;subscribed_at:number;delivery_state:string|null;http_status:number|null;attempts:number|null;service_worker_status:'received'|'displayed'|null;receipt_error:string|null}
function PushTestPanel({call}:{call:Call}){
 const [items,setItems]=useState<PushDiagnostic[]>([]),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 async function load(){setError('');try{setItems(await call<PushDiagnostic[]>('push/diagnostics'))}catch(e){setError((e as Error).message)}}
 useEffect(()=>{void load()},[call])
 async function send(level:'green'|'yellow'|'red'){
  setBusy(true);setError('');setMessage('')
  try{await call('push/test',{level});setMessage('Uji '+({green:'HIJAU',yellow:'KUNING',red:'MERAH'}[level])+' masuk antrean untuk perangkat sesi ini. HTTP accepted bukan bukti notifikasi tampil.');await load()}
  catch(e){setError((e as Error).message)}
  finally{setBusy(false)}
 }
 return <section className="panel stack">
  <div className="section-header"><div><h2>Web Push per perangkat</h2><p>Pengiriman diproses backend dan dicoba ulang melalui cron.</p></div><BellRing size={20}/></div>
  <div className="button-row">{([{level:'green',label:'Tes HIJAU'},{level:'yellow',label:'Tes KUNING'},{level:'red',label:'Tes MERAH'}] as const).map(item=><button key={item.level} className="secondary" disabled={busy} onClick={()=>send(item.level)}>{item.label}</button>)}</div>
  <Message text={message}/><Err text={error}/>
  <div className="button-row"><strong>Diagnosis pengiriman</strong><button className="secondary" onClick={()=>void load()}><RefreshCw size={15}/>Muat ulang</button></div>
  <small className="muted">Accepted berarti layanan push menerima permintaan. “Diterima SW” dan “Ditampilkan SW” dilaporkan service worker, bukan konfirmasi bahwa pengguna melihatnya.</small>
  {items.length?<div className="notice-list">{items.map(item=><article key={item.device_id}>
   <div><b>{item.username} · perangkat {item.device_id}</b><p>Outbox: {item.delivery_state||'belum ada kiriman'}{item.http_status?` · HTTP ${item.http_status}`:''}{item.attempts?` · ${item.attempts} percobaan`:''}</p>
   <small>{item.service_worker_status==='displayed'?'Ditampilkan SW':item.service_worker_status==='received'?'Diterima SW':'Belum ada receipt SW'}{item.receipt_error?` · ${item.receipt_error}`:''}</small></div>
  </article>)}</div>:<small className="muted">Belum ada perangkat push terdaftar.</small>}
 </section>
}
function Auto({sim,call,refresh}:{sim:Sim;call:Call;refresh:()=>void}){
 const [interval,setInterval]=useState(sim.interval_minutes),[prob,setProb]=useState(Math.round(sim.probability*100)),[seed,setSeed]=useState(String(sim.seed)),[clock,setClock]=useState(wibInput(sim.now)),[msg,setMsg]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function command(action:string){if(action==='reset'&&!window.confirm('Reset simulator dan riwayat DEMO?'))return;setBusy(true);setError('');setMsg('');try{await call('simulator/'+action,{});refresh();setMsg('Perintah simulator diterapkan.')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <div className="stack"><section className="panel"><div className="section-header"><div><h2>Kontrol otomatis</h2><p>Pergerakan virtual dijalankan oleh cron di server.</p></div><RadioTower size={21}/></div><div className="sim-clock"><span><i className={'state-dot '+sim.state}/>{stateLabels[sim.state]}</span><div><Clock3 size={15}/>{formatDate(sim.now)}</div></div><div className="button-row">{([{key:'start',name:'Mulai',allowed:sim.state==='stopped',Icon:Play},{key:'pause',name:'Jeda',allowed:sim.state==='running',Icon:Pause},{key:'resume',name:'Lanjutkan',allowed:sim.state==='paused',Icon:Play},{key:'stop',name:'Hentikan',allowed:sim.state!=='stopped',Icon:Square},{key:'reset',name:'Reset',allowed:true,Icon:RotateCcw}]).map(a=><button key={a.key} className={a.key==='start'?'primary':'secondary'} disabled={busy||!a.allowed} onClick={()=>command(a.key)}><a.Icon size={15}/>{a.name}</button>)}</div><Message text={msg}/><Err text={error}/></section><section className="panel"><div className="section-header"><h2>Pengaturan simulasi</h2><Settings2 size={20}/></div><SaveForm save={()=>call('simulator/config',{interval_minutes:interval,probability:prob/100,seed:seed===''?crypto.getRandomValues(new Uint32Array(1))[0]%2147483647:Number(seed),...(sim.state==='stopped'&&wibEpoch(clock)!==sim.now?{now:wibEpoch(clock)}:{})})} onDone={()=>{setMsg('Pengaturan simulasi disimpan.');refresh()}}><Field label="Interval cron (menit)"><select value={interval} onChange={e=>setInterval(Number(e.target.value))}>{[1,2,5,10,15].map(i=><option key={i}>{i}</option>)}</select></Field><Num label="Probabilitas anomali (%)" value={prob} min={0} max={100} onChange={setProb}/><Field label="Seed acak (opsional)"><input type="number" step="1" min="0" max="2147483647" value={seed} onChange={e=>setSeed(e.target.value)}/></Field><Field label="Jam awal simulasi (WIB)"><input type="datetime-local" required disabled={sim.state!=='stopped'} value={clock} onChange={e=>setClock(e.target.value)}/></Field></SaveForm></section></div>
}
function Manual({sim,call,refresh,workers,sites,schedules}:{sim:Sim;call:Call;refresh:()=>void;workers:Worker[];sites:Site[];schedules:Schedule[]}){
 const [worker,setWorker]=useState(workers[0]?.id||''),[scenario,setScenario]=useState('normal'),[clock,setClock]=useState(wibInput(sim.now).slice(0,10)+'T08:05'),[location,setLocation]=useState(''),[yard,setYard]=useState(''),[lat,setLat]=useState(''),[lng,setLng]=useState(''),[speed,setSpeed]=useState(''),[accuracy,setAccuracy]=useState(''),[duration,setDuration]=useState(''),[connected,setConnected]=useState(true),[permit,setPermit]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<{summary:Summary;points:number;findings:Anomaly[];auto_paused?:boolean;evaluation?:{worker_id:string;expected_status:Severity|null;actual_status:Severity;summary_status:Severity;phase:string;reason:string;dominant_finding?:{code:string;severity:string;reason:string}|null;stale_non_target?:{worker_id:string;latest_age_minutes:number|null}[]}}|null>(null)
 const schedule=schedules.find(s=>s.worker_id===worker)
 function choose(id:string){setScenario(id);setResult(null);setError('');setYard('');setLat('');setLng('');setSpeed('');setAccuracy('');setDuration('');setLocation('');setConnected(id!=='signal_loss');setPermit(false);const work=schedule?.work_start??480;const t:Record<string,number>={normal:work+5,recovery:work+5,not_departed:schedule?.depart_by??420,late_risk:work-1,late:work+10,outside:work+60,idle:work+60,wrong_yard:work+60,signal_loss:work+60,jump:work+60};if(t[id]!==undefined)setClock(clock.slice(0,10)+'T'+toTime(t[id]))}
 const payload={worker_id:worker,scenario,now:wibEpoch(clock),...(yard?{yard_id:yard}:{}),...(lat!==''?{latitude:Number(lat)}:{}),...(lng!==''?{longitude:Number(lng)}:{}),...(speed!==''?{speed:Number(speed)}:{}),...(accuracy!==''?{accuracy:Number(accuracy)}:{}),...(duration!==''?{duration_minutes:Number(duration)}:{}),connected,permitted:permit}
 const hint=(txt:string)=> <small className="muted">{txt}</small>
 return <div className="stack">
  <section className="panel">
   <div className="section-header"><div><h2>Skenario manual</h2><p>Pilih skenario untuk mengisi kondisi awal, lalu tinjau input GPS.</p></div></div>
   <div className="scenario-list">{Object.entries(scenarioNames).map(([id,n])=><button type="button" className={id===scenario?'selected':''} key={id} aria-pressed={id===scenario} onClick={()=>choose(id)}>{n}</button>)}</div>
  </section>
  <form className="panel stack" onSubmit={async e=>{e.preventDefault();setError('');setBusy(true);setResult(null);try{if((lat==='')!==(lng===''))throw Error('Lengkapi latitude dan longitude.');setResult(await call('simulator/manual',payload));refresh()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}}>
   <h2>Input GPS · {scenarioNames[scenario]}</h2>
   {scenario==='custom'&&<small>Input khusus memakai histori dari koordinat yang diisi. Untuk menguji perpindahan setelah tiba, pilih Keluar yard atau Salah lokasi penugasan.</small>}
   <div className="form-grid">
    <Field label="Personel"><select required value={worker} onChange={e=>setWorker(e.target.value)}>{workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
    <Field label="Tanggal dan jam simulasi (WIB)"><input type="datetime-local" required value={clock} onChange={e=>setClock(e.target.value)}/></Field>
    <Field label="Lokasi GPS"><select value={location} onChange={e=>{const s=sites.find(s=>s.id===e.target.value);setLocation(e.target.value);setLat(s?String(s.latitude):'');setLng(s?String(s.longitude):'')}}><option value="">Sesuai skenario / koordinat</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <Field label="Yard tujuan"><select value={yard} onChange={e=>setYard(e.target.value)}><option value="">Sesuai jadwal</option>{sites.filter(s=>s.kind==='yard').map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    {[{name:'Latitude',v:lat,set:setLat,min:-90,max:90},{name:'Longitude',v:lng,set:setLng,min:-180,max:180},{name:'Kecepatan (km/jam)',v:speed,set:setSpeed,min:0},{name:'Akurasi GPS (m)',v:accuracy,set:setAccuracy,min:0},{name:'Durasi kondisi (menit)',v:duration,set:setDuration,min:0}].map(f=><Field key={f.name} label={f.name}><input type="number" step="any" min={f.min} max={f.max} placeholder="Sesuai skenario" value={f.v} onChange={e=>f.set(e.target.value)}/></Field>)}
    <div className="checkboxes"><label><input type="checkbox" checked={connected} onChange={e=>setConnected(e.target.checked)}/>Koneksi GPS aktif</label><label><input type="checkbox" checked={permit} onChange={e=>setPermit(e.target.checked)}/>Keluar yard dengan izin</label></div>
   </div>
   <details className="preview" open><summary>Preview input</summary><div>{scenarioNames[scenario]} · {scenario==='normal'||scenario==='recovery'?'Semua personel':workers.find(w=>w.id===worker)?.name} · {Number.isFinite(payload.now)?formatDate(payload.now):'Waktu belum valid'}</div><pre>{JSON.stringify(payload,null,2)}</pre></details>
   {hint('Jam simulasi menggunakan WIB. Hasil ditentukan oleh jadwal dan aturan aktif.')}
   <div><button className="primary" disabled={busy||!worker}><Send size={16}/>{busy?'Mengirim…':'Kirim Simulasi'}</button></div><Err text={error}/>
  </form>
  {result&&<section aria-live="polite" className="panel">
   <div className="section-header"><h2>Hasil evaluasi</h2><Pill level={result.summary.status}/></div>
   {result.auto_paused&&<Message text="Simulator otomatis dijeda sebelum skenario manual."/>}
   {result.evaluation&&<div className="stack">
    <div className="button-row"><span>Expected: {result.evaluation.expected_status?<Pill level={result.evaluation.expected_status}/>:<span>Belum ditentukan</span>}</span><span>Actual personel: <Pill level={result.evaluation.actual_status}/></span><span>Ringkasan dataset: <Pill level={result.evaluation.summary_status}/></span></div>
    <p><strong>{result.evaluation.phase}.</strong> {result.evaluation.reason}</p>
    {('dominant_finding' in result.evaluation)&&result.evaluation.dominant_finding&&<p>Finding dominan: <strong>{result.evaluation.dominant_finding.code}</strong> ({result.evaluation.dominant_finding.severity}) — {result.evaluation.dominant_finding.reason}</p>}
    {('stale_non_target' in result.evaluation)&&result.evaluation.stale_non_target?.length?<p className="error">Baseline non-target stale: {result.evaluation.stale_non_target.map(item=>item.worker_id).join(', ')}.</p>:<p className="muted">Baseline delapan personel non-target segar.</p>}
   </div>}
   <p>{result.summary.summary}</p><small>{result.points} titik diproses</small>
   {Array.isArray(result.findings)&&result.findings.map((f,i)=><p key={i}>{f.reason}</p>)}
  </section>}
 </div>
}
export function Simulator({call,revision,refresh,poll}:{call:Call;revision:number;refresh:()=>void;poll:number}){const [mode,setMode]=useState<'auto'|'manual'>('auto');const sim=useData<Sim>(call,'simulator',revision,poll),workers=useData<Worker[]>(call,'workers',revision),sites=useData<Site[]>(call,'sites',revision),sched=useData<Schedule[]>(call,'schedules',revision)
 const err=sim.error||workers.error||sites.error||sched.error
 return <div className="stack"><PushTestPanel call={call}/><div className="tabs"><button aria-pressed={mode==='auto'} onClick={()=>setMode('auto')}>Otomatis</button><button aria-pressed={mode==='manual'} onClick={()=>setMode('manual')}>Manual</button></div><Err text={err}/>{sim.data?(mode==='auto'?<Auto sim={sim.data} call={call} refresh={refresh}/>:workers.data&&sites.data&&sched.data?(workers.data.length?<Manual sim={sim.data} workers={workers.data} sites={sites.data} schedules={sched.data} call={call} refresh={refresh}/>:<Empty>Tambahkan personel DEMO untuk menjalankan simulasi.</Empty>):<Busy/>):!err&&<Busy/>}</div>
}
