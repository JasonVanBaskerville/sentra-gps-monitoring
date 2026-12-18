// Uji DEMO terawasi. Login melalui halaman SENTRA, semua kredensial tetap di browser.
import { chromium } from '@playwright/test'
import { performance } from 'node:perf_hooks'

const origin = 'https://sentra-monitoring.jasonchristiawan3.workers.dev'
const browser = await chromium.launch({ headless: false })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(origin)
  await page.getByRole('heading', { name: 'Masuk ke SENTRA' }).waitFor()
  await page.waitForResponse(async response => new URL(response.url()).pathname === '/api/login' &&
    response.ok() && (await response.json()).role === 'admin', { timeout: 600_000 })
  const panel = await context.newPage()
  await panel.route(origin + '/uji-hp-lokal', route => route.fulfill({contentType: 'text/html', body: '<html lang="id"></html>'}))
  await panel.goto(origin + '/uji-hp-lokal')
  const get = async path => {
    return panel.evaluate(async path => {
      const response = await fetch('/api/' + path)
      if (!response.ok) throw Error('GET ' + path + ' HTTP ' + response.status)
      return response.json()
    }, path)
  }
  const { csrf } = await get('me')
  const sim = await get('simulator?dataset=DEMO')
  const summary = await get('monitoring/summary?dataset=DEMO')
  if (sim.state !== 'paused' || summary.status !== 'green') throw Error('Uji memerlukan DEMO dijeda dan baseline HIJAU.')
  // Tutup dashboard. Halaman lokal kosong berikut hanya mencatat pengamatan operator.
  await page.close()
  await panel.setContent('<html lang="id"><meta charset="utf-8"><title>Uji HP direktur</title><main style="font:22px system-ui;margin:8%"><h1>Uji HP direktur</h1><p id="step"></p><button style="font:inherit;padding:12px" disabled></button> <button id="miss" hidden>Lewati jika tidak terlihat</button></main></html>')
  async function observe(label, button, allowMiss = false) {
    return panel.evaluate(({label, button, allowMiss}) => new Promise(resolve => {
      const action = document.querySelector('button')
      const miss = document.querySelector('#miss')
      document.querySelector('#step').textContent = label
      action.textContent = button
      action.disabled = false
      miss.hidden = !allowMiss
      function finish(seen) {
        action.disabled = true
        miss.hidden = true
        resolve(seen)
      }
      action.onclick = () => finish(true)
      miss.onclick = () => finish(false)
    }), {label, button, allowMiss})
  }
  await observe('Tutup SENTRA di HP, kunci layar, dan siapkan jaringan yang ingin diuji.', 'Mulai tiga siklus')
  const day = Math.floor((sim.now + 7 * 3600000) / 86400000) * 86400000 - 7 * 3600000
  const measurements = []
  for (let cycle = 1; cycle <= 3; cycle++) {
    for (const [scenario, minute, color, status] of [
      ['outside', 550, 'KUNING', 'yellow'], ['late', 500, 'MERAH', 'red'],
      ['outside', 560, 'KUNING', 'yellow'], ['recovery', 485, 'HIJAU', 'green']
    ]) {
      const start = performance.now()
      const actual = await panel.evaluate(async ({csrf, data}) => {
        const response = await fetch('/api/simulator/manual?dataset=DEMO', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify(data)
        })
        if (!response.ok) throw Error('Skenario DEMO HTTP ' + response.status)
        return (await response.json()).summary.status
      }, { csrf, data: { worker_id: 'p01', scenario, now: day + minute * 60000,
        ...(scenario === 'outside' ? { duration_minutes: 10 } : {}) } })
      if (actual !== status) throw Error('Periksa hasil skenario ' + scenario + ' (' + actual + ').')
      const seen = await observe('Siklus ' + cycle + ' · ' + color + '. Klik segera saat warna ini tampak di HP.', 'Terlihat di HP', true)
      const ms = seen ? Math.round(performance.now() - start) : null
      measurements.push(ms)
      console.log(JSON.stringify({ cycle, status, observed_ms: ms }))
    }
  }
  const seen = measurements.filter(ms => ms !== null)
  console.log(JSON.stringify({ total: measurements.length, seen: seen.length,
    mean_ms: seen.length ? Math.round(seen.reduce((a,b) => a+b, 0) / seen.length) : null,
    max_ms: seen.length ? Math.max(...seen) : null,
    under_5s_pct: 100 * seen.filter(ms => ms < 5000).length / measurements.length }))
} finally {
  await browser.close()
}
