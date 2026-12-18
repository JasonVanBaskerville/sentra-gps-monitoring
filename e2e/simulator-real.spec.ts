import { expect, test } from '@playwright/test'

const enabled = process.env.SENTRA_E2E_REAL === '1'
const username = process.env.SENTRA_E2E_USERNAME || ''
const password = process.env.SENTRA_E2E_PASSWORD || ''

test.skip(!enabled || !username || !password, 'Set SENTRA_E2E_REAL=1, SENTRA_E2E_USERNAME dan SENTRA_E2E_PASSWORD untuk backend nyata.')
test('UAT exact payload outside dan wrong_yard memakai Worker nyata', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'UAT exact payload memakai form desktop agar kontrol select stabil.')
  test.setTimeout(60_000)
  await page.goto('/')
  await page.getByLabel('Nama pengguna').fill(username)
  await page.getByLabel('Kata sandi').fill(password)
  await page.getByRole('button', { name: 'Masuk' }).click()
  const menu = page.getByRole('button', { name: 'Buka menu' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('button', { name: 'Simulator GPS' }).click()
  await page.getByRole('button', { name: 'Manual', exact: true }).click()

  for (const item of [
    { scenario:'outside', label:'Keluar yard', worker:'Aditya Pratama', time:'2026-12-15T09:30', yard:'cakung', lat:'-6.1770', lng:'106.9480' },
    { scenario:'wrong_yard', label:'Salah lokasi penugasan', worker:'Citra Lestari', time:'2026-12-15T11:00', yard:'marunda', lat:'-6.1740', lng:'106.9480' }
  ]) {
    await page.getByRole('button', { name: item.label, exact: true }).click()
    await page.getByLabel('Personel').selectOption({ label: item.worker })
    await page.getByLabel('Tanggal dan jam simulasi (WIB)').fill(item.time)
    await page.getByLabel('Yard tujuan').selectOption(item.yard)
    await page.getByLabel('Latitude').fill(item.lat)
    await page.getByLabel('Longitude').fill(item.lng)
    await page.getByLabel('Kecepatan (km/jam)').fill('5')
    await page.getByLabel('Akurasi GPS (m)').fill('5')
    await page.getByLabel('Durasi kondisi (menit)').fill('10')
    await page.getByRole('button', { name: 'Kirim Simulasi' }).click()
    await expect(page.locator('section[aria-live="polite"]').getByText('Perhatian', { exact: true }).first()).toBeVisible()
    await expect(page.getByText(`Finding dominan: ${item.scenario}`, { exact: false })).toBeVisible()
  }
})
