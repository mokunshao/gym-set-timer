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

/** 订阅后台推送；需要已有通知权限，失败返回 null */
export async function subscribePush(): Promise<PushSubscriptionJson | null> {
  if (!pushConfigured) return null
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  try {
    const reg = await navigator.serviceWorker.ready

    const res = await fetch(`${API}/vapid`)
    if (!res.ok) return null
    const { key } = (await res.json()) as { key?: string }
    if (!key) return null
    const serverKey = fromBase64Url(key)

    const existing = await reg.pushManager.getSubscription()
    if (existing) {
      // 服务端换过 VAPID 密钥时，旧订阅会让 subscribe 抛错，先退订再重订
      const current = existing.options?.applicationServerKey
      const currentB64 = current ? btoa(String.fromCharCode(...new Uint8Array(current))) : ''
      if (currentB64 === btoa(String.fromCharCode(...serverKey))) return toJson(existing)
      await existing.unsubscribe()
    }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: serverKey,
    })
    return toJson(sub)
  } catch {
    return null
  }
}

/** 登记一条到点推送 */
export async function schedulePush(
  subscription: PushSubscriptionJson,
  endAt: number,
  title: string,
  body: string,
): Promise<ScheduleResult> {
  if (!pushConfigured) return 'error'
  try {
    const res = await fetch(`${API}/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription, endAt, title, body }),
    })
    if (res.status === 429) return 'quota'
    return res.ok ? 'ok' : 'error'
  } catch {
    return 'error'
  }
}

/** 取消已登记的推送（跳过休息、结束训练等） */
export async function cancelPush(subscription: PushSubscriptionJson): Promise<void> {
  if (!pushConfigured) return
  try {
    await fetch(`${API}/cancel`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription }),
    })
  } catch {
    // 取消失败无所谓：到点最多多一条提醒
  }
}
