// 组数计时 - Service Worker
// Vite 产物带 hash 文件名，不能硬编码预缓存列表，改为按请求类型选策略：
//   - 页面（HTML）      网络优先，失败回退缓存  → 新版本上线能及时更新，离线仍能打开
//   - /assets/*（hash） 缓存优先                → 文件名变了 URL 就变，可以永久缓存
//   - 其它同源静态资源   先返回缓存、后台更新     → 图标、manifest
//
// 这个应用可能部署在根路径（Cloudflare Pages）或子路径（GitHub Pages 的 /<repo>/），
// 所以所有路径都相对于 SW 自身和它的 scope 计算，不写死。
const CACHE = 'gym-set-timer-v2'
const CACHE_PREFIX = 'gym-set-timer-'

const SW_PATH = new URL(self.location.href).pathname
const SCOPE_PATH = new URL(self.registration.scope).pathname
const ASSETS_PATH = `${SCOPE_PATH}assets/`

self.addEventListener('install', () => {
  // 不阻塞安装；资源在首次访问时按上面的策略进入缓存
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // 只清理自己旧版本的缓存。GitHub Pages 上多个项目共用同一个 origin，
      // caches 按 origin 共享，不能动别人的。
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE && k.startsWith(CACHE_PREFIX)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

async function networkFirst(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) cache.put(request, response.clone())
    return response
  } catch (err) {
    const cached = await cache.match(request)
    if (cached) return cached
    throw err
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    const cache = await caches.open(CACHE)
    cache.put(request, response.clone())
  }
  return response
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone())
      return response
    })
    .catch(() => undefined)
  return cached || (await network) || Response.error()
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // sw.js 本身永远走网络
  if (url.pathname === SW_PATH) return
  // 只处理自己 scope 内的请求，不碰同 origin 下其它项目的资源
  if (!url.pathname.startsWith(SCOPE_PATH)) return

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request))
    return
  }
  if (url.pathname.startsWith(ASSETS_PATH)) {
    event.respondWith(cacheFirst(request))
    return
  }
  event.respondWith(staleWhileRevalidate(request))
})

// 点系统通知（休息结束提醒）回到页面
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) return client.focus()
        }
        return self.clients.openWindow(new URL('./', self.registration.scope).href)
      }),
  )
})

// 服务端推送：即使页面被系统挂起，这条也由浏览器直接唤醒 SW 处理
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  event.waitUntil(
    self.registration.showNotification(data.title || '休息结束', {
      body: data.body || '可以开始下一组了',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'rest-end',
      requireInteraction: true,
      data: { url: new URL('./', self.registration.scope).href },
    }),
  )
})
