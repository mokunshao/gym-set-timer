import { useCallback, useRef } from 'react'

/**
 * 休息结束的提示音。iOS 要求在用户手势里创建 / 恢复 AudioContext，
 * 所以在点「开始训练」时调用 unlock()。
 */
export function useAudioCue(): { unlock: () => void; beep: () => void } {
  const ctxRef = useRef<AudioContext | null>(null)

  const unlock = useCallback(() => {
    try {
      if (!ctxRef.current) ctxRef.current = new AudioContext()
      if (ctxRef.current.state === 'suspended') void ctxRef.current.resume()
    } catch {
      // 不支持音频时静默
    }
  }, [])

  const beep = useCallback(() => {
    const ctx = ctxRef.current
    if (!ctx || ctx.state !== 'running') return
    const t0 = ctx.currentTime
    // 三声短促上升的提示音：[起始偏移秒, 频率 Hz]
    const notes: Array<[number, number]> = [[0, 880], [0.22, 880], [0.44, 1174]]
    notes.forEach(([offset, freq]) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t0 + offset)
      gain.gain.exponentialRampToValueAtTime(0.5, t0 + offset + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.2)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t0 + offset)
      osc.stop(t0 + offset + 0.22)
    })
  }, [])

  return { unlock, beep }
}

/** 震动（仅 Android 支持，iOS 网页没有此 API） */
export function vibrate(pattern: number[]): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern)
  } catch {
    // ignore
  }
}
