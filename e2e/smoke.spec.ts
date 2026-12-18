import { expect, test } from '@playwright/test'

test('layar masuk dan PWA tersedia', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Masuk ke SENTRA' })).toBeVisible()
  await expect(page).toHaveTitle('SENTRA · Monitoring Operasional')

  const manifest = await page.evaluate(async () => {
    const response = await fetch('/manifest.webmanifest')
    return response.json()
  })
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: '192x192' }),
    expect.objectContaining({ sizes: '512x512' })
  ]))

  await expect.poll(() => page.evaluate(async () =>
    Boolean(await navigator.serviceWorker.getRegistration('/sw.js'))
  )).toBe(true)
})

test('layout layar masuk tidak overflow horizontal', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Masuk ke SENTRA' })).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth
  )).toBe(true)
})

test('menampilkan fallback ketika modul aplikasi gagal dimuat', async ({ page }) => {
  await page.route('**/assets/*.js', route => route.abort())
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('SENTRA belum dapat dimuat')
  await expect(page.getByRole('link', { name: 'Muat ulang SENTRA' })).toHaveAttribute('href', '/')
})

test('menampilkan pemulihan saat React gagal merender halaman', async ({ page }) => {
  await page.addInitScript(() => {
    const getItem = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key === 'sentra-theme') throw new DOMException('storage blocked', 'SecurityError')
      return getItem.call(this, key)
    }
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Halaman tidak dapat ditampilkan' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Muat ulang aplikasi' })).toHaveAttribute('href', '/')
})

test('membedakan sesi berakhir dari kegagalan API saat bootstrap', async ({ page }) => {
  await page.route('**/api/me*', route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'server unavailable' })
  }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sesi tidak dapat diverifikasi' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Muat ulang aplikasi' })).toBeVisible()
})

test('menjelaskan status izin notifikasi yang diblokir', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, value: 'denied' })
  })
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.slice('/api/'.length)
    const response = path === 'me'
      ? { error: 'Masuk untuk melanjutkan' }
      : path === 'login'
        ? { username: 'admin-ui-test', role: 'admin', csrf: 'test-csrf' }
        : path === 'monitoring/summary'
          ? { status: 'green', personnel: 1, active: 0, updated_at: Date.now(), now: Date.now(), summary: 'Normal', priority: '', poll_seconds: 20 }
          : path === 'notifications' ? [] : {}
    await route.fulfill({
      status: path === 'me' ? 401 : 200,
      contentType: 'application/json',
      body: JSON.stringify(response)
    })
  })
  await page.goto('/')
  await page.getByLabel('Nama pengguna').fill('admin-ui-test')
  await page.getByLabel('Kata sandi').fill('local-ui-test-password')
  await page.getByRole('button', { name: 'Masuk' }).click()
  const menuButton = page.getByRole('button', { name: 'Buka menu' })
  if (await menuButton.isVisible()) await menuButton.click()
  await page.getByRole('button', { name: 'Notifikasi' }).click()
  await expect(page.getByRole('alert')).toContainText('Izin notifikasi diblokir di browser ini.')
})
