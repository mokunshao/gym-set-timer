import { useEffect } from 'react'

/**
 * 训练期间让屏幕保持常亮（Wake Lock API，iOS 16.4+ / Android Chrome）。
 * 系统在切后台时会自动释放，所以回到前台要重新申请。
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let disposed = false
    let lock: WakeLockSentinel | null = null

    const request = async () => {
      try {
        const l = await navigator.wakeLock.request('screen')
        if (disposed) {
          await l.release()
          return
        }
        lock = l
        l.addEventListener('release', () => {
          if (lock === l) lock = null
        })
      } catch {
        // 用户或系统拒绝时忽略
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !lock) void request()
    }

    void request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release()
      lock = null
    }
  }, [active])
}
