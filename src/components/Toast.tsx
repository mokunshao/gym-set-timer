import { useEffect, useState } from 'react'

export interface ToastState {
  id: number
  msg: string
}

/** 顶部轻提示，2.2 秒后自动消失 */
export function Toast({ toast }: { toast: ToastState | null }) {
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (!toast) return
    setShow(true)
    const t = setTimeout(() => setShow(false), 2200)
    return () => clearTimeout(t)
  }, [toast])

  if (!toast) return null
  return <div className={`toast ${show ? 'show' : ''}`}>{toast.msg}</div>
}
