/**
 * 服务端推送（Web Push）客户端。
 * 地址来自构建变量 VITE_PUSH_API；没配置时整个功能自动关闭，只用本地通知。
 */

const API = String(import.meta.env.VITE_PUSH_API ?? '').replace(/\/+$/, '')

export const pushConfigured = API.length > 0

export interface PushSubscriptionJson {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export type ScheduleResult = 'ok' | 'quota' | 'error'

export type SubscribeResult =
  | { ok: true; subscription: PushSubscriptionJson }
  | { ok: false; reason: string }

const withTimeout = <T,>(promise: Promise<T>, ms: number, message: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ])

function toJson(sub: PushSubscription): PushSubscriptionJson | null {
  const json = sub.toJSON()
  const { endpoint, keys } = json
  if (!endpoint || !keys?.p256dh || !keys.auth) return null
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
  const bin = atob(b64 + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 订阅后台推送；失败时把具体原因带回去，方便在界面上说清楚为什么不能用 */
export async function subscribePush(): Promise<SubscribeResult> {
  if (!pushConfigured) return { ok: false, reason: '没有配置推送服务地址' }
  if (!('serviceWorker' in navigator)) return { ok: false, reason: '浏览器不支持 Service Worker' }
  if (!('PushManager' in window)) return { ok: false, reason: '浏览器不支持 Web Push' }
  try {
    const reg = await withTimeout(navigator.serviceWorker.ready, 6000, 'Service Worker 迟迟没有就绪')

    const res = await withTimeout(fetch(`${API}/vapid`), 8000, '连不上推送服务')
    if (!res.ok) return { ok: false, reason: `推送服务返回 ${res.status}` }
    const { key } = (await res.json()) as { key?: string }
    if (!key) return { ok: false, reason: '推送服务没有返回公钥' }
    const serverKey = fromBase64Url(key)

    const existing = await reg.pushManager.getSubscription()
    if (existing) {
      // 服务端换过 VAPID 密钥时，旧订阅会让 subscribe 抛错，先退订再重订
      const current = existing.options?.applicationServerKey
      const currentB64 = current ? btoa(String.fromCharCode(...new Uint8Array(current))) : ''
      if (currentB64 === btoa(String.fromCharCode(...serverKey))) {
        const json = toJson(existing)
        return json ? { ok: true, subscription: json } : { ok: false, reason: '旧订阅数据不完整' }
      }
      await existing.unsubscribe()
    }

    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey })
    const json = toJson(sub)
    if (!json) return { ok: false, reason: '订阅数据缺少 endpoint 或 keys' }
    return { ok: true, subscription: json }
  } catch (e) {
    // 常见原因：浏览器关闭了推送服务（如 Brave 默认关闭）、iOS 未添加到主屏幕、系统级限制
    console.warn('[push] 订阅失败', e)
    return { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
}

/** 登记一条到点推送；切走 App 时请求容易被系统掐断，所以带 keepalive 并重试一次 */
export async function schedulePush(
  subscription: PushSubscriptionJson,
  endAt: number,
  title: string,
  body: string,
): Promise<ScheduleResult> {
  if (!pushConfigured) return 'error'
  const send = async (): Promise<ScheduleResult> => {
    const res = await fetch(`${API}/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription, endAt, title, body }),
      keepalive: true,
    })
    if (res.status === 429) return 'quota'
    return res.ok ? 'ok' : 'error'
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await send()
      if (result !== 'error') return result
    } catch {
      // 网络抖动 / 页面被挂起，稍后重试
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 600))
  }
  return 'error'
}

/** 取消已登记的推送；带上 endAt，避免误删刚登记的新一段休息 */
export async function cancelPush(subscription: PushSubscriptionJson, endAt?: number): Promise<void> {
  if (!pushConfigured) return
  const query = Number.isFinite(endAt) && endAt ? `?endAt=${endAt}` : ''
  try {
    await fetch(`${API}/cancel${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription, endAt }),
      keepalive: true,
    })
  } catch {
    // 取消失败无所谓：到点最多多一条提醒
  }
}
