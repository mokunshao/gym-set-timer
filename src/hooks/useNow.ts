import { useEffect, useState } from 'react'

/**
 * 返回一个每隔 intervalMs 更新一次的「当前时间」。
 * 计时显示全部基于它与 restEndAt 的差值计算，所以切后台 / 锁屏回来仍然准确；
 * 页面重新可见时会立刻校准一次，不等下一个 tick。
 */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, intervalMs])

  return now
}
