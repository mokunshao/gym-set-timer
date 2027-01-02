import { useCallback, useEffect, useState } from 'react'

/** iOS Safari 标签页里没有 Notification，只有「添加到主屏幕」的 PWA 才支持 */
const supported = typeof window !== 'undefined' && 'Notification' in window

/**
 * 休息结束的系统通知。只有页面不在前台时才弹（正在看着屏幕就只响铃，不打扰）。
 * 注意：浏览器把后台页面的定时器挂起时（手机锁屏 / 切走后被冻结），
 * 通知也无法准时触发，需要服务端推送才能保证送达。
 */
export function useRestNotification() {
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? Notification.permission : 'denied',
  )

  // 回到页面时同步一次权限，用户可能在浏览器设置里改过
  useEffect(() => {
    if (!supported) return
    const sync = () => setPermission(Notification.permission)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  /** 申请权限（必须在用户手势里调用） */
  const request = useCallback(async (): Promise<NotificationPermission> => {
    if (!supported) return 'denied'
    try {
      const result = await Notification.requestPermission()
      setPermission(result)
      return result
    } catch {
      return Notification.permission
    }
  }, [])

  const notify = useCallback(async (title: string, body: string): Promise<boolean> => {
    if (!supported || Notification.permission !== 'granted') return false
    // 页面可见且窗口有焦点 = 用户正在看计时器，只响铃；否则（切走 / 最小化 / 被别的窗口盖住）推通知
    if (document.visibilityState === 'visible' && document.hasFocus()) return false
    const options: NotificationOptions = {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'rest-end',
      silent: true, // 页面自己已经响铃，避免吵两遍
    }
    try {
      const reg = await navigator.serviceWorker?.getRegistration()
      if (reg) await reg.showNotification(title, options)
      else new Notification(title, options)
      return true
    } catch {
      return false
    }
  }, [])

  return { supported, permission, request, notify }
}
