import { chromium } from '@playwright/test'

const browser = await chromium.launch({headless:false})
try {
  const page = await browser.newPage()
  await page.goto('https://sentra-monitoring.jasonchristiawan3.workers.dev/')
  await page.getByRole('button',{name:'Simulator GPS'}).click({timeout:600000})
  await page.getByRole('button',{name:'Manual',exact:true}).click()
  for (const [label,worker,time,yard,lat,lon,duration] of [
    ['Semua pekerja normal','p01','09:20'],['Keluar yard','p01','09:30','cakung','-6.1770','106.9480','10'],
    ['Kembali normal','p01','09:40'],['Semua pekerja normal','p03','10:50'],
    ['Salah lokasi penugasan','p03','11:00','marunda','-6.1740','106.9480','10'],['Kembali normal','p03','11:10'],
    ['Diam terlalu lama','p02','10:45',null,null,null,'35'],['GPS kehilangan sinyal','p04','14:00',null,null,null,'10']
  ]) {
    await page.getByRole('button',{name:label,exact:true}).click()
    await page.getByLabel('Personel').selectOption(worker)
    await page.getByLabel('Tanggal dan jam simulasi (WIB)').fill('2026-12-15T'+time)
    if(yard){
      await page.getByLabel('Yard tujuan').selectOption(yard)
      for(const [field,value] of [['Latitude',lat],['Longitude',lon],['Kecepatan (km/jam)','5'],['Akurasi GPS (m)','5']])
        await page.getByLabel(field,{exact:true}).fill(value)
    }
    if(duration) await page.getByLabel('Durasi kondisi (menit)').fill(duration)
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/simulator/manual')
    await page.getByRole('button',{name:'Kirim Simulasi'}).click()
    const r=await response, data=await r.json()
    if(!r.ok()) throw Error(JSON.stringify(data))
    const detail=await page.evaluate(async()=> (await fetch('/api/monitoring/detail?dataset=DEMO')).json())
    const points=detail.workers.find(w=>w.id===worker).points
    console.log(JSON.stringify({payload:r.request().postDataJSON(),evaluation:data.evaluation,count:data.points,points}))
  }
}finally{await browser.close()}
