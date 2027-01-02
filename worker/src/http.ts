/** 统一的 JSON 响应，带 CORS 头（前端和 Worker 不同源） */
export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'cache-control': 'no-store',
    },
  })
}

export function fail(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status)
}

/** FNV-1a 64 位，把 endpoint 压成稳定的短名字给 Durable Object 用 */
export function hashName(input: string): string {
  let h = 0xcbf29ce484222325n
  for (let i = 0; i < input.length; i++) {
    h ^= BigInt(input.charCodeAt(i))
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return h.toString(16)
}

export interface PushSubscriptionJson {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export function isSubscription(value: unknown): value is PushSubscriptionJson {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  const keys = v.keys as Record<string, unknown> | undefined
  return (
    typeof v.endpoint === 'string' &&
    v.endpoint.startsWith('https://') &&
    typeof keys?.p256dh === 'string' &&
    typeof keys?.auth === 'string'
  )
}
