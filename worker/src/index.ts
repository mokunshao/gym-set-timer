import { fail, hashName, isSubscription, json } from './http'

export { RestAlarm } from './rest-alarm'
export { Quota } from './quota'

/** 休息最多 30 分钟（计划里 restSec 上限 1800），留一点余量防止被乱用 */
const MAX_AHEAD_MS = 45 * 60 * 1000

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
        },
      })
    }

    const url = new URL(req.url)

    try {
      if (url.pathname === '/health') return json({ ok: true })

      // 前端拿 VAPID 公钥来订阅
      if (url.pathname === '/vapid' && req.method === 'GET') {
        if (!env.VAPID_PUBLIC_KEY) return fail('服务端未配置 VAPID 公钥', 503)
        return json({ key: env.VAPID_PUBLIC_KEY, limit: dailyLimit(env) })
      }

      if (url.pathname === '/schedule' && req.method === 'POST') return schedule(req, env)
      if (url.pathname === '/cancel' && req.method === 'POST') return cancel(req, env)

      return fail('not found', 404)
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 500)
    }
  },
}

function dailyLimit(env: Env): number {
  const n = Number(env.DAILY_PUSH_LIMIT)
  return Number.isFinite(n) && n > 0 ? n : 500
}

async function schedule(req: Request, env: Env): Promise<Response> {
  const payload = (await req.json()) as {
    subscription?: unknown
    endAt?: unknown
    title?: unknown
    body?: unknown
  }

  if (!isSubscription(payload.subscription)) return fail('subscription 不完整')
  const subscription = payload.subscription

  const endAt = Number(payload.endAt)
  const now = Date.now()
  if (!Number.isFinite(endAt)) return fail('endAt 不合法')
  if (endAt > now + MAX_AHEAD_MS) return fail('endAt 太远')
  if (endAt < now - 60_000) return fail('endAt 已经过去了')

  const limit = dailyLimit(env)
  const quotaRes = await env.QUOTA.get(env.QUOTA.idFromName('global')).fetch('https://quota/take', {
    method: 'POST',
    body: JSON.stringify({ limit }),
  })
  const quota = (await quotaRes.json()) as { ok: boolean; used: number; limit: number }
  if (!quota.ok) return json({ ok: false, reason: 'quota', used: quota.used, limit: quota.limit }, 429)

  await env.REST_ALARM.get(env.REST_ALARM.idFromName(hashName(subscription.endpoint))).fetch(
    'https://alarm/schedule',
    {
      method: 'POST',
      body: JSON.stringify({
        subscription,
        endAt,
        title: typeof payload.title === 'string' && payload.title ? payload.title.slice(0, 60) : '休息结束',
        body: typeof payload.body === 'string' ? payload.body.slice(0, 200) : '',
      }),
    },
  )

  return json({ ok: true, endAt, used: quota.used, limit: quota.limit })
}

async function cancel(req: Request, env: Env): Promise<Response> {
  const payload = (await req.json()) as { subscription?: unknown; endAt?: unknown }
  if (!isSubscription(payload.subscription)) return fail('subscription 不完整')
  const endAt = Number(payload.endAt)
  const query = Number.isFinite(endAt) && endAt > 0 ? `?endAt=${endAt}` : ''
  await env.REST_ALARM.get(env.REST_ALARM.idFromName(hashName(payload.subscription.endpoint))).fetch(
    `https://alarm/cancel${query}`,
    { method: 'POST' },
  )
  return json({ ok: true })
}
