import { fail, json, type PushSubscriptionJson } from './http'
import { sendPush } from './push'

interface Job {
  subscription: PushSubscriptionJson
  endAt: number
  title: string
  body: string
}

/**
 * 一台设备一个实例：休息开始时把「到点推送」登记进来，Durable Object 的 alarm
 * 会在指定时间触发，不受页面是否存活影响。加时 = 重新登记，跳过/结束 = 取消。
 */
export class RestAlarm {
  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)

    if (url.pathname === '/cancel') {
      // 带上 endAt：只有当前存的任务就是它时才取消，避免把刚登记的新休息删掉
      const endAt = Number(url.searchParams.get('endAt') ?? 0)
      const job = await this.state.storage.get<Job>('job')
      if (job && endAt > 0 && job.endAt !== endAt) return json({ ok: true, skipped: true })
      await this.state.storage.deleteAll()
      await this.state.storage.deleteAlarm()
      return json({ ok: true, cancelled: true })
    }

    if (url.pathname === '/schedule' && req.method === 'POST') {
      const job = (await req.json()) as Job
      await this.state.storage.put('job', job)
      await this.state.storage.setAlarm(job.endAt)
      return json({ ok: true, endAt: job.endAt })
    }

    if (url.pathname === '/status') {
      const job = await this.state.storage.get<Job>('job')
      return json({ ok: true, pending: job ? job.endAt : null })
    }

    return fail('未知的 Durable Object 路径', 404)
  }

  async alarm(): Promise<void> {
    const job = await this.state.storage.get<Job>('job')
    await this.state.storage.deleteAll()
    if (!job) return
    try {
      await sendPush(this.env, job.subscription, JSON.stringify({ title: job.title, body: job.body }))
    } catch {
      // 推送失败（订阅失效、网络问题）不重试，避免刷屏
    }
  }
}
