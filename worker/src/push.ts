import type { PushSubscriptionJson } from './http'
import { vapidAuthorization } from './vapid'
import { encryptWebPush, type PushKeys } from './webpush'
import { utf8 } from './crypto'

/** 把一条通知推给指定订阅；404/410 表示订阅已失效，直接忽略 */
export async function sendPush(env: Env, subscription: PushSubscriptionJson, payload: string): Promise<void> {
  const { endpoint, keys } = subscription
  const audience = new URL(endpoint).origin

  const authorization = await vapidAuthorization({
    privateJwk: JSON.parse(env.VAPID_PRIVATE_KEY) as JsonWebKey,
    publicKey: env.VAPID_PUBLIC_KEY,
    subject: env.VAPID_SUBJECT,
    audience,
  })

  const body = await encryptWebPush(utf8(payload), keys as PushKeys)

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization,
      ttl: '300',
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
    },
    body,
  })

  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`推送服务返回 ${res.status}`)
  }
}
