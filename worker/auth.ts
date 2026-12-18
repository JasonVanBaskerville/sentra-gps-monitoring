import {audit,digest,hex,query,rateLimit,requireValue,str,type Body} from './common'
export interface Session {id:string;user_id:string;username:string;role:'admin'|'direktur';csrf:string}
const cookieName='__Host-sentra'
const cookieAttrs='; Path=/; HttpOnly; Secure; SameSite=Strict'
export const expiredCookie=cookieName+'='+cookieAttrs+'; Max-Age=0'
export async function session(db:D1Database,r:Request){
  const raw=(r.headers.get('Cookie')||'').split(';').map(t=>t.trim()).find(t=>t.startsWith(cookieName+'='))?.slice(cookieName.length+1)
  if(!raw||raw.length!==72)return null
  return query(db,'SELECT s.id,s.csrf,u.id user_id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires>?',await digest(raw),Date.now()).first<Session>()
}
export async function login(db:D1Database,r:Request,body:Body){
  const username=str(body.username,'nama pengguna',80)
  requireValue(typeof body.password==='string'&&body.password.length<=256,'Periksa kata sandi')
  await rateLimit(db,'login:'+await digest(r.headers.get('CF-Connecting-IP')||'local'),20,600_000)
  await rateLimit(db,'account:'+await digest(username.toLowerCase()),10,600_000)
  const user=await query(db,'SELECT * FROM users WHERE username=?',username).first<{id:string;username:string;role:Session['role'];password:string}>()
  const [salt,hash]=(user?.password||'00000000000000000000000000000000$'+'0'.repeat(128)).split('$')
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(body.password),'PBKDF2',false,['deriveBits'])
  const derived=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-512'},material,512)
  const candidate=hex(derived)
  let delta=candidate.length^hash.length
  for(let i=0;i<candidate.length;i++)delta|=candidate.charCodeAt(i)^hash.charCodeAt(i)
  if(!user||delta){await audit(db,username,'Login gagal',null).run();requireValue(false,'Nama pengguna atau kata sandi salah.',401)}
  const raw=crypto.randomUUID()+crypto.randomUUID(),id=await digest(raw),csrf=crypto.randomUUID()
  await db.batch([query(db,'INSERT INTO sessions VALUES(?,?,?,?)',id,user.id,csrf,Date.now()+43200000),audit(db,user.username,'Login',null)])
  return {session:{id,csrf,user_id:user.id,username:user.username,role:user.role},cookie:cookieName+'='+raw+cookieAttrs+'; Max-Age=43200'}
}

