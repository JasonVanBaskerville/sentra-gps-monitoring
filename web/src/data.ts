import {useEffect,useState} from 'react'
import type {Call} from './model'
export function useData<T>(call:Call,path:string,revision=0,poll=0){
 const [result,setResult]=useState<{call:Call;path:string;value:T}|null>(null),[error,setError]=useState('')
 useEffect(()=>{const controller=new AbortController();let pending=false
 const load=async()=>{if(pending||controller.signal.aborted)return;pending=true;try{const value=await call<T>(path,undefined,controller.signal);if(!controller.signal.aborted){setResult({call,path,value});setError('')}}catch(e){if(!controller.signal.aborted)setError((e as Error).message)}finally{pending=false}}
 setError('');void load();const id=poll?window.setInterval(()=>{if(!document.hidden)void load()},poll*1000):undefined
 const focus=()=>{if(!document.hidden&&poll)void load()};document.addEventListener('visibilitychange',focus)
 return()=>{controller.abort();clearInterval(id);document.removeEventListener('visibilitychange',focus)}
 },[call,path,revision,poll])
 return {data:result?.call===call&&result?.path===path?result.value:null,error}
}
