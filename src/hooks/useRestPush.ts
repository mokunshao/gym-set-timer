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
  const lastSynced = useRef('')

  /** 申请订阅（幂等），返回失败原因用于界面提示 */
  const enable = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!pushConfigured) return { ok: false, reason: '没有配置推送服务地址' }
    const result = await subscribePush()
    if (!result.ok) return { ok: false, reason: result.reason }
    setSubscription(result.subscription)
    return { ok: true }
  }, [])

  // 休息状态变化 → 登记 / 取消
  useEffect(() => {
    if (!subscription) return
    const resting = session?.phase === 'rest' && session.restEndAt !== null
    const key = resting ? `rest:${session.restEndAt}` : 'idle'
    if (key === lastSynced.current) return
    lastSynced.current = key

    if (resting) void schedulePush(subscription, session.restEndAt!, '休息结束', upNextText(session, plan))
    else void cancelPush(subscription)
  }, [session, plan, subscription])

  return { enable, ready: Boolean(subscription), configured: pushConfigured }
}
