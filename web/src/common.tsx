import { useCallback,useEffect,useState,type ReactNode } from 'react'
import { Radar,ArrowRight,Eye,EyeOff,LockKeyhole,MapPin,Moon,Sun,Clock3,LoaderCircle,BellRing,AlertTriangle,ShieldCheck,CirclePause,TriangleAlert,ShieldAlert } from 'lucide-react'
import { type Account,type Call,type Severity,labels,request } from './model'

export function Brand(){return <div className="brand" aria-label="SENTRA"><span className="brand-icon"><Radar size={26} strokeWidth={2.15}/></span><span>SENTRA<span className="brand-period">.</span></span></div>}
export function Theme(){const [dark,setDark]=useState(()=>localStorage.getItem('sentra-theme')==='dark');useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('sentra-theme',dark?'dark':'light')},[dark]);return <button className="icon-button" title={dark?'Gunakan mode terang':'Gunakan mode gelap'} onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</button>}
export const LevelIcon=({level,size=18}:{level:Severity;size?:number})=>{const Icon=({green:ShieldCheck,yellow:TriangleAlert,red:ShieldAlert,inactive:CirclePause})[level]||CirclePause;return <Icon size={size}/>}
export function Pill({level}:{level:Severity}){return <span className={'pill '+level}><LevelIcon level={level} size={14}/>{labels[level]||'Tidak aktif'}</span>}
export const Busy=()=> <div role="status" className="busy"><LoaderCircle className="spin" size={19}/> Memuat data…</div>
export const Message=({text}:{text:string})=>text?<p role="status" className="message">{text}</p>:null
export const Err=({text}:{text:string})=>text?<p role="alert" className="error"><AlertTriangle size={16}/>{text}</p>:null
export function Empty({children}:{children:ReactNode}){return <div className="empty">{children}</div>}
export function Login({onLogin}:{onLogin:(a:Account)=>void}){
 const [show,setShow]=useState(false),[user,setUser]=useState(''),[password,setPass]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 return <main className="login"><section className="cover" aria-label="Diagram cakupan operasional Jakarta"><div className="cover-map"/><div className="cover-top"><Brand/></div><div className="cover-title"><span className="eyebrow"><span className="signal-dot"/> SMART EMPLOYEE TRACKING &amp; RISK ALERT</span><h1>Monitoring<br/>operasional<span>.</span></h1></div><div className="map-label loc1"><i/>Cakung</div><div className="map-label loc2"><i/>Cilincing</div><div className="map-label loc3"><i/>Marunda</div><div className="cover-bottom"><div><MapPin size={16}/> Cakupan operasional</div><strong>Jakarta dan sekitarnya</strong></div></section><section className="auth"><div className="auth-top"><div className="mobile-brand"><Brand/></div><Theme/></div><form className="login-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{onLogin(await request<Account>('login','DEMO','',{username:user.trim(),password}))}catch(err){setError(String((err as Error).message))}finally{setBusy(false)}}}><span className="login-icon"><LockKeyhole size={23}/></span><p className="eyebrow accent">AKSES WORKSPACE</p><h2>Masuk ke SENTRA</h2><p className="muted login-intro">Gunakan akun Anda untuk mengakses ruang monitoring operasional.</p><label>Nama pengguna<input autoFocus autoCapitalize="none" autoComplete="username" placeholder="Masukkan nama pengguna" required maxLength={120} value={user} onChange={e=>setUser(e.target.value)}/></label><label>Kata sandi<span className="password-wrap"><input autoComplete="current-password" type={show?'text':'password'} placeholder="Masukkan kata sandi" value={password} required maxLength={256} onChange={e=>setPass(e.target.value)}/><button type="button" title={show?'Sembunyikan kata sandi':'Tampilkan kata sandi'} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button></span></label><Err text={error}/><button className="primary login-button" disabled={busy}>{busy?'Memeriksa akun…':'Masuk'}{busy?<LoaderCircle className="spin" size={17}/>:<ArrowRight size={18}/>}</button></form><div className="auth-footer"><Clock3 size={14}/> Zona waktu Asia/Jakarta (WIB)</div></section></main>
}
export async function enablePush(call:Call){
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw Error('Web Push belum tersedia di browser ini. Pada iPhone, buka SENTRA dari Layar Utama.')
 const permission=await Notification.requestPermission()
 if(permission!=='granted')throw Error('Izin notifikasi belum diberikan.')
 const config=await call<{enabled:boolean;publicKey:string|null}>('push/config')
 if(!config.enabled||!config.publicKey)throw Error('Kunci VAPID belum dikonfigurasi di server.')
 const reg=await navigator.serviceWorker.ready, text=config.publicKey.replace(/-/g,'+').replace(/_/g,'/')
 const bytes=Uint8Array.from(atob(text+'='.repeat((4-text.length%4)%4)),v=>v.charCodeAt(0))
 let sub=await reg.pushManager.getSubscription()
 if(sub && sub.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).toString()!==bytes.toString()){await sub.unsubscribe();sub=null}
 sub=sub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})
 await call('push/subscribe',sub.toJSON())
}
export function pushErrorMessage(error:unknown){
 const name=error&&typeof error==='object'&&'name'in error&&typeof error.name==='string'?error.name:''
 const message=error&&typeof error==='object'&&'message'in error&&typeof error.message==='string'?error.message:''
 if(name==='NotAllowedError'||name==='PermissionDeniedError')return 'Izin notifikasi diblokir. Izinkan notifikasi untuk situs ini di pengaturan browser, lalu coba lagi.'
 if(name==='NotSupportedError')return 'Browser ini tidak mendukung Web Push. Gunakan browser yang mendukung notifikasi dan buka SENTRA melalui HTTPS.'
 if(name==='SecurityError')return 'Notifikasi hanya dapat diaktifkan dari situs HTTPS dengan izin browser.'
 if(/registration failed|push service error/i.test(message))return 'Browser gagal menghubungi layanan push. Periksa koneksi atau firewall, lalu coba lagi; jika tetap gagal, hubungi administrator.'
 return message||'Pendaftaran notifikasi gagal. Muat ulang SENTRA, periksa izin browser, lalu coba lagi.'
}
type PushConfiguration={enabled:boolean;publicKey:string|null;subscribed:boolean}
export function PushButtons({call}:{call:Call}){
 const [msg,setMsg]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('Memeriksa status notifikasi…'),[statusError,setStatusError]=useState(false)
 const refreshStatus=useCallback(async()=>{
  setStatusError(false)
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)){setStatus('Browser ini tidak mendukung Web Push. Gunakan browser yang mendukung notifikasi dan buka SENTRA melalui HTTPS.');setStatusError(true);return}
  if(Notification.permission==='denied'){setStatus('Izin notifikasi diblokir di browser ini. Buka pengaturan situs untuk mengizinkannya, lalu muat ulang SENTRA.');setStatusError(true);return}
  if(Notification.permission!=='granted'){setStatus('Notifikasi belum aktif. Tekan “Aktifkan notifikasi”, lalu izinkan permintaan dari browser.');return}
  try{
   const [config,registration]=await Promise.all([call<PushConfiguration>('push/config'),navigator.serviceWorker.getRegistration()])
   if(!config.enabled||!config.publicKey){setStatus('Server belum siap: konfigurasi Web Push belum tersedia. Hubungi administrator.');setStatusError(true);return}
   if(!registration){setStatus('Service worker belum siap. Muat ulang SENTRA, lalu periksa kembali.');setStatusError(true);return}
   const subscription=await registration.pushManager.getSubscription()
   if(subscription&&config.subscribed)setStatus('Aktif: izin diberikan dan subscription perangkat ini tersimpan di server.')
   else if(subscription)setStatus('Subscription ada di browser, tetapi belum tersimpan di server. Tekan “Aktifkan notifikasi” untuk mendaftarkannya.')
   else if(config.subscribed){setStatus('Server mencatat subscription, tetapi browser tidak menemukannya. Daftarkan ulang perangkat ini.');setStatusError(true)}
   else setStatus('Izin diberikan, tetapi perangkat ini belum terdaftar. Tekan “Aktifkan notifikasi”.')
  }catch(error){setStatus(pushErrorMessage(error));setStatusError(true)}
 },[call])
 useEffect(()=>{void refreshStatus();window.addEventListener('focus',refreshStatus);return()=>window.removeEventListener('focus',refreshStatus)},[refreshStatus])
 async function go(test:boolean){
  setBusy(true);setErr('');setMsg('')
  try{if(test){await call('push/test',{});setMsg('Percobaan dicatat. Periksa status pengiriman di inbox.')}else{await enablePush(call);setMsg('Pendaftaran notifikasi berhasil dikirim ke server.')}await refreshStatus()}
  catch(error){setErr(pushErrorMessage(error))}
  finally{setBusy(false)}
 }
 return <div><div className="button-row"><button className="primary" disabled={busy} onClick={()=>go(false)}><BellRing size={17}/>Aktifkan notifikasi</button><button className="secondary" disabled={busy} onClick={()=>go(true)}>Kirim percobaan</button></div>{statusError?<Err text={status}/>:<Message text={status}/>}<Message text={msg}/><Err text={err}/></div>
}
