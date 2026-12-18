import {createHash} from 'node:crypto'
import {env,execute,quote} from './provision.mjs'
const token=env('SENTRA_DEVICE_TOKEN'),worker=env('SENTRA_WORKER_ID'),id=env('SENTRA_DEVICE_ID')
if(token.length<32||![worker,id].every(v=>/^[\w.-]{1,80}$/.test(v)))throw new Error('Token minimal 32 karakter dan ID alfanumerik.')
execute("INSERT INTO devices(id,token_hash,dataset,worker_id) VALUES("+[id,createHash('sha256').update(token).digest('hex'),'LIVE',worker].map(quote).join(',')+");")

