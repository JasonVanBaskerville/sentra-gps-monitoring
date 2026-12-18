import type {Status} from './engine'
const text:Record<Status,string>={green:'Seluruh personel aktif memiliki sinyal segar dan kondisi normal.',yellow:'Ada kondisi yang memerlukan perhatian.',red:'Terdapat anomali prioritas tinggi yang perlu diperiksa.',inactive:'Monitoring tidak aktif.'}
export function summarize(status:Status){return text[status]}
/** Adapter opsional untuk lapisan presentasi. Hanya teks, tanpa akses mutasi D1. */
export interface SummaryAdapter { summarize(input:{template:string;recommendations:string[]}):Promise<string> }
export async function assistedSummary(template:string,recommendations:string[],adapter?:SummaryAdapter){
  if(!adapter)return template
  try{return (await adapter.summarize({template,recommendations})).slice(0,500)||template}catch{return template}
}

