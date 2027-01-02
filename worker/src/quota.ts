import { json } from './http'

/**
 * 每日推送条数闸门：超过上限就不登记，前端会退化成只响铃。
 * 免费计划本身超额也只是失败不扣费，这层是为了连免费额度都别浪费。
 */
export class Quota {
  constructor(private state: DurableObjectState) {}

  async fetch(req: Request): Promise<Response> {
    const { limit } = (await req.json()) as { limit?: number }
    const max = typeof limit === 'number' && limit > 0 ? limit : 500
    const today = new Date().toISOString().slice(0, 10)
    const stored = (await this.state.storage.get<{ day: string; used: number }>('daily')) ?? { day: today, used: 0 }
    const used = stored.day === today ? stored.used : 0

    if (used >= max) return json({ ok: false, used, limit: max })
    await this.state.storage.put('daily', { day: today, used: used + 1 })
    return json({ ok: true, used: used + 1, limit: max })
  }
}
