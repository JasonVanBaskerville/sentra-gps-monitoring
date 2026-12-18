self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
async function reportPushReceipt(token, phase, deviceAt, error) {
  try {
    const response = await fetch('/api/push/receipt', {
      method:'POST', credentials:'omit', cache:'no-store',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token,phase,device_at:deviceAt,...(error ? {error} : {})})
    })
    if (!response.ok) console.warn('SENTRA push receipt rejected', response.status)
  } catch {
    console.warn('SENTRA push receipt could not be recorded')
  }
}
self.addEventListener('push', event => {
  const receivedAt = Date.now()
  let data = {}
  try { data = event.data?.json() || {} } catch {}
  event.waitUntil((async () => {
    const token = typeof data.receipt === 'string' ? data.receipt : ''
    const received = token ? reportPushReceipt(token, 'received', receivedAt) : Promise.resolve()
    try {
      await self.registration.showNotification(data.title || 'SENTRA', {
        body: data.body || 'Periksa pembaruan monitoring.', icon:'/sentra-192.png',
        badge:'/sentra-192.png', tag:data.tag || 'sentra', data:{url:data.url || '/?detail=1'}
      })
      if (token) await reportPushReceipt(token, 'displayed', Date.now())
    } catch (error) {
      if (token) await reportPushReceipt(token, 'error', Date.now(), error instanceof Error ? error.name.slice(0, 64) : 'Error')
      throw error
    } finally {
      await received
    }
  })())
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  let url = new URL('/?detail=1', self.location.origin)
  try {
    const target = new URL(event.notification.data?.url || url, self.location.origin)
    if (target.origin === self.location.origin && target.pathname === '/') url = target
  } catch {}
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true})
    for (const client of clients) {
      if (new URL(client.url).origin === url.origin) {
        const opened = await client.navigate(url.href)
        if (opened) return opened.focus()
      }
    }
    return self.clients.openWindow(url.href)
  })())
})
