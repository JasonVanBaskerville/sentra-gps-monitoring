import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
export function env(name){const value=process.env[name];if(!value)throw new Error('Isi environment '+name);return value}
export const quote=value=>"'"+String(value).replaceAll("'","''")+"'"
export function execute(sql){
  const dir=mkdtempSync(join(tmpdir(),'sentra-'))
  try{
    const file=join(dir,'provision.sql');writeFileSync(file,sql,{mode:0o600})
    const target=process.argv.includes('--remote')?'--remote':'--local'
    const proc=spawnSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'d1','execute','DB',target,'--file',file,'--yes'],{stdio:'inherit'})
    if(proc.status!==0)throw new Error('Provisioning D1 gagal.')
  }finally{rmSync(dir,{recursive:true,force:true})}
}

