import { useCallback, useEffect, useState } from 'react'

/** iOS Safari 标签页里没有 Notification，只有「添加到主屏幕」的 PWA 才支持 */
const supported = typeof window !== 'undefined' && 'Notification' in window

/**
 * 休息结束的系统通知：只要拿到权限就每次都推，不判断页面是否在前台。
 * 注意：浏览器把页面挂起时（手机锁屏 / 切走后被冻结），通知也无法准时触发，
 * 需要服务端推送才能保证送达。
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
    const options: NotificationOptions = {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'rest-end',
      // 页面被挂起时铃声响不起来，就让通知留着别自动消失
      requireInteraction: true,
    }
    try {
      const reg = await activeRegistration()
      if (reg) await reg.showNotification(title, options)
      else new Notification(title, options)
      return true
    } catch {
      return false
    }
  }, [])

  return { supported, permission, request, notify }
}

/** 拿一个已激活的 Service Worker；刚打开页面时它可能还没注册好，等一小会儿 */
async function activeRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined
  const reg = await navigator.serviceWorker.getRegistration()
  if (reg?.active) return reg
  return Promise.race<ServiceWorkerRegistration | undefined>([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
  ])
}
