import { expect, test } from '@playwright/test'

test('kontrol simulator dan skenario manual meneruskan perintah UI yang benar', async ({ page }) => {
  const sim = {
    state: 'stopped' as 'stopped' | 'paused' | 'running',
    now: Date.parse('2026-12-15T01:00:00Z'),
    interval_minutes: 1,
    probability: 0,
    seed: 42,
    last_tick: 0
  }
  const manualScenarios: string[] = []
  const summary = (status: string) => ({
    status, personnel: 1, active: 0, updated_at: sim.now, now: sim.now,
    summary: 'Status simulasi.', priority: 'Tidak perlu tindakan', poll_seconds: 20
  })

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname.slice('/api/'.length)
    const method = route.request().method()
    let response: unknown = {}
    let status = 200

    if (path === 'me') {
      status = 401
      response = { error: 'Belum masuk.' }
    } else if (path === 'login') {
      response = { username: 'admin-ui-test', role: 'admin', csrf: 'test-csrf' }
    } else if (path === 'monitoring/summary') {
      response = summary('green')
    } else if (path === 'simulator' && method === 'GET') {
      response = sim
    } else if (path.startsWith('simulator/')) {
      const command = path.slice('simulator/'.length)
      if (command === 'manual') {
        const body: { scenario?: unknown } = route.request().postDataJSON()
        const scenario = typeof body.scenario === 'string' ? body.scenario : ''
        manualScenarios.push(scenario)
        const statusByScenario: Record<string, string> = {
          normal: 'green', late_risk: 'yellow', late: 'red', recovery: 'green'
        }
        response = { summary: summary(statusByScenario[scenario] || 'green'), points: 1, findings: [] }
      } else {
        const states: Record<string, typeof sim.state> = {
          start: 'running', pause: 'paused', resume: 'running', stop: 'stopped', reset: 'stopped'
        }
        if (states[command]) sim.state = states[command]
        response = sim
      }
    } else if (path === 'workers') {
      response = [{ id: 'p01', name: 'Personel Uji', position: 'Operasional' }]
    } else if (path === 'sites') {
      response = [
        { id: 'yard-1', name: 'Yard Uji', kind: 'yard', latitude: -6.2, longitude: 106.8, radius: 300 },
        { id: 'mess-1', name: 'Mess Uji', kind: 'mess', latitude: -6.21, longitude: 106.81, radius: 200 }
      ]
    } else if (path === 'schedules') {
      response = [{
        worker_id: 'p01', yard_id: 'yard-1', mess_id: 'mess-1', track_start: 360,
        work_start: 480, work_end: 1020, depart_by: 420, tolerance: 15,
        days: [1, 2, 3, 4, 5, 6, 7], exempt: false, static_activity: false
      }]
    }

    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(response) })
  })

  await page.goto('/')
  await page.getByLabel('Nama pengguna').fill('admin-ui-test')
  await page.getByLabel('Kata sandi').fill('local-ui-test-password')
  await page.getByRole('button', { name: 'Masuk' }).click()
  const menuButton = page.getByRole('button', { name: 'Buka menu' })
  if (await menuButton.isVisible()) await menuButton.click()
  await page.getByRole('button', { name: 'Simulator GPS' }).click()

  await page.getByRole('button', { name: 'Mulai' }).click()
  await expect(page.getByText('Berjalan', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Jeda' }).click()
  await expect(page.getByText('Dijeda', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Lanjutkan' }).click()
  await expect(page.getByText('Berjalan', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Hentikan' }).click()
  await expect(page.getByText('Berhenti', { exact: true })).toBeVisible()
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(page.getByText('Berhenti', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Manual', exact: true }).click()
  for (const [scenario, label, expected] of [
    ['normal', 'Semua pekerja normal', 'Normal'],
    ['late_risk', 'Risiko terlambat', 'Perhatian'],
    ['late', 'Terlambat aktual', 'Kritis'],
    ['recovery', 'Kembali normal', 'Normal']
  ]) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await page.getByRole('button', { name: 'Kirim Simulasi' }).click()
    await expect(page.getByText(expected, { exact: true })).toBeVisible()
  }
  expect(manualScenarios).toEqual(['normal', 'late_risk', 'late', 'recovery'])
})
