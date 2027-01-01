import { useEffect, useRef, useState } from 'react'
import { clampInt } from '../parser'

interface NumberFieldProps {
  value: number
  onCommit: (v: number) => void
  min: number
  max: number
  /** 输入被清空时回退到的值 */
  fallback: number
  step?: number
  ariaLabel: string
}

/**
 * 数字输入框。本地保留正在输入的字符串，这样清空再重打、输入过程中的中间态都不会被
 * 父组件的数值覆盖；每次有效输入立即提交（已截断到范围内），失焦时把显示归一化。
 */
export function NumberField({ value, onCommit, min, max, fallback, step, ariaLabel }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value))
  // 记录最近一次自己提交上去的值，用来区分「外部改了」和「自己改了」
  const committedRef = useRef(value)

  useEffect(() => {
    if (value !== committedRef.current) {
      committedRef.current = value
      setDraft(String(value))
    }
  }, [value])

  return (
    <input
      type="number"
      inputMode="numeric"
      pattern="[0-9]*"
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = parseInt(e.target.value, 10)
        if (Number.isNaN(n)) return
        const c = clampInt(n, min, max, fallback)
        committedRef.current = c
        onCommit(c)
      }}
      onBlur={() => setDraft(String(committedRef.current))}
    />
  )
}
