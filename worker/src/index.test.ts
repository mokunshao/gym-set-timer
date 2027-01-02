import { describe, expect, it } from 'vitest'
import worker from './index'

const jsonOk = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

function makeEnv(quotaOk = true) {
  const alarmCalls: string[] = []
  const env = {
    VAPID_PUBLIC_KEY: 'test-public-key',
    VAPID_PRIVATE_KEY: '{}',
    VAPID_SUBJECT: 'mailto:test@example.com',
    DAILY_PUSH_LIMIT: '10',
    QUOTA: {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () => jsonOk({ ok: quotaOk, used: quotaOk ? 1 : 10, limit: 10 }),
      }),
    },
    REST_ALARM: {
      idFromName: () => ({}),
      get: () => ({
        fetch: async (url: string) => {
          alarmCalls.push(url)
          return jsonOk({ ok: true })
        },
      }),
    },
  } as unknown as Env
  return { env, alarmCalls }
}

const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'pkey', auth: 'asecret' },
}

const post = (path: string, body: unknown) =>
  new Request(`https://push.example.com${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('推送 Worker 路由', () => {
  it('/vapid 返回公钥和每日上限', async () => {
    const { env } = makeEnv()
    const res = await worker.fetch(new Request('https://push.example.com/vapid'), env)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ key: 'test-public-key', limit: 10 })
  })

  it('缺少 subscription 时拒绝登记', async () => {
    const { env } = makeEnv()
    const res = await worker.fetch(post('/schedule', { endAt: Date.now() + 60_000 }), env)
    expect(res.status).toBe(400)
  })

  it('endAt 超过 45 分钟时拒绝', async () => {
    const { env } = makeEnv()
    const res = await worker.fetch(
      post('/schedule', { subscription, endAt: Date.now() + 60 * 60 * 1000 }),
      env,
    )
    expect(res.status).toBe(400)
  })

  it('正常登记会写入定时任务', async () => {
    const { env, alarmCalls } = makeEnv()
    const endAt = Date.now() + 90_000
    const res = await worker.fetch(post('/schedule', { subscription, endAt, title: '休息结束', body: '下一组' }), env)
    expect(res.status).toBe(200)
    expect(alarmCalls).toEqual(['https://alarm/schedule'])
    expect(await res.json()).toMatchObject({ ok: true, endAt, used: 1, limit: 10 })
  })

  it('配额用完时返回 429 且不登记', async () => {
    const { env, alarmCalls } = makeEnv(false)
    const res = await worker.fetch(post('/schedule', { subscription, endAt: Date.now() + 60_000 }), env)
    expect(res.status).toBe(429)
    expect(alarmCalls).toEqual([])
    expect(await res.json()).toMatchObject({ ok: false, reason: 'quota' })
  })

  it('取消会打到同一个 Durable Object', async () => {
    const { env, alarmCalls } = makeEnv()
    const res = await worker.fetch(post('/cancel', { subscription }), env)
    expect(res.status).toBe(200)
    expect(alarmCalls).toEqual(['https://alarm/cancel'])
  })

  it('OPTIONS 预检直接放行', async () => {
    const { env } = makeEnv()
    const res = await worker.fetch(new Request('https://push.example.com/schedule', { method: 'OPTIONS' }), env)
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })
})
