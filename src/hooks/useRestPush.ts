import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelPush, pushConfigured, schedulePush, subscribePush, type PushSubscriptionJson } from '../push'
import { upNextText } from '../session'
import type { Exercise, Session } from '../types'

/**
 * 把「休息中」这件事同步给服务端：到点由服务器发推送，所以切到别的 app、
 * 甚至页面被系统冻结也能收到。没有配置推送服务时什么都不做。
 */
export function useRestPush(session: Session | null, plan: Exercise[]) {
  const [subscription, setSubscription] = useState<PushSubscriptionJson | null>(null)
  const [tick, setTick] = useState(0)
  /** 已经成功同步过的状态，避免重复请求 */
  const synced = useRef<string | null>(null)
  /** 上一段休息的结束时间，取消时带上它，防止误删新任务 */
  const lastEndAt = useRef<number | undefined>(undefined)

  /** 申请订阅（幂等），返回失败原因用于界面提示 */
  const enable = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!pushConfigured) return { ok: false, reason: '没有配置推送服务地址' }
    const result = await subscribePush()
    if (!result.ok) return { ok: false, reason: result.reason }
    setSubscription(result.subscription)
    return { ok: true }
  }, [])

  const sync = useCallback(async () => {
    if (!subscription) return
    const resting = session?.phase === 'rest' && session.restEndAt !== null
    const key = resting ? `rest:${session.restEndAt}` : 'idle'
    if (synced.current === key) return

    if (resting) {
      lastEndAt.current = session.restEndAt!
      const result = await schedulePush(
        subscription,
        session.restEndAt!,
        '休息结束',
        upNextText(session, plan),
      )
      // 失败就不记状态，回到前台时会重试
      if (result === 'ok' || result === 'quota') synced.current = key
    } else {
      await cancelPush(subscription, lastEndAt.current)
      synced.current = key
    }
  }, [subscription, session, plan])

  useEffect(() => {
    void sync()
  }, [sync, tick])

  // 切走时那次请求可能被系统掐断，回到前台补一次
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  return { enable, ready: Boolean(subscription), configured: pushConfigured }
}
