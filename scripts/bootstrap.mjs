import {randomBytes,randomUUID,pbkdf2Sync} from 'node:crypto'
import {env,execute,quote} from './provision.mjs'
const username=env('SENTRA_USERNAME').trim(),pw=env('SENTRA_PASSWORD'),role=env('SENTRA_ROLE')
if(!['admin','direktur'].includes(role)||pw.length<14||pw.length>256||!username||username.length>80)throw new Error('Gunakan role admin/direktur, username 1–80 dan kata sandi 14–256 karakter.')
const salt=randomBytes(16).toString('hex'),hash=pbkdf2Sync(pw,salt,100000,64,'sha512').toString('hex')
execute('INSERT INTO users(id,username,role,password) VALUES('+[randomUUID(),username,role,salt+'$'+hash].map(quote).join(',')+');')

