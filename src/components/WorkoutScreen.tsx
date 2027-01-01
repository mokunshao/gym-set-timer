import { useCallback, useEffect, useRef, useState } from 'react'
import { useNow } from '../hooks/useNow'
import { useWakeLock } from '../hooks/useWakeLock'
import { exerciseLabel, exerciseSpec } from '../session'
import {
  addRest, advance, completeSet, finish, skipExercise, skipRest, undo,
} from '../session'
import { fmtClock, fmtElapsed } from '../parser'
import type { Exercise, Session } from '../types'

interface WorkoutScreenProps {
  plan: Exercise[]
  session: Session
  onSessionChange: (updater: (s: Session) => Session) => void
  /** 休息结束时的提示（响铃 + 震动） */
  onCue: () => void
}

export function WorkoutScreen({ plan, session, onSessionChange, onCue }: WorkoutScreenProps) {
  const now = useNow(true)
  useWakeLock(true)

  const [flash, setFlash] = useState(false)
  const flashTimer = useRef<number | null>(null)

  const ex = plan[session.exIdx]
  const isRest = session.phase === 'rest'
  const remain = session.restEndAt === null ? 0 : session.restEndAt - now

  // 用 ref 拿到最新的 session / plan，供键盘等副作用使用
  const sessionRef = useRef(session)
  sessionRef.current = session
  const planRef = useRef(plan)
  planRef.current = plan

  const fireCue = useCallback(() => {
    onCue()
    setFlash(true)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(false), 1200)
  }, [onCue])

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current)
  }, [])

  // 休息倒计时归零：提示并推进到下一组。按 restStartedAt 去重，避免同一段休息触发两次
  const restExpired = isRest && session.restEndAt !== null && remain <= 0
  const firedForRef = useRef<number | null>(null)
  useEffect(() => {
    if (!restExpired || session.restStartedAt === null) return
    if (firedForRef.current === session.restStartedAt) return
    firedForRef.current = session.restStartedAt
    fireCue()
    onSessionChange((s) => advance(s, planRef.current, Date.now()))
  }, [restExpired, session.restStartedAt, fireCue, onSessionChange])

  const act = useCallback(
    (fn: (s: Session, plan: Exercise[], now: number) => Session) =>
      onSessionChange((s) => fn(s, planRef.current, Date.now())),
    [onSessionChange],
  )

  // 键盘：空格 = 完成 / 跳过休息，Z = 撤销
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        const s = sessionRef.current
        if (s.phase === 'rest') act(skipRest)
        else act(completeSet)
      } else if (e.key === 'z' || e.key === 'Z') {
        onSessionChange((s) => undo(s, Date.now()))
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [act, onSessionChange])

  if (!ex) return null

  const dots = Array.from({ length: ex.sets }, (_, i) =>
    i < session.setIdx ? 'done' : i === session.setIdx ? 'current' : '',
  )

  const lastSet = session.setIdx >= ex.sets
  const nextEx = plan[session.exIdx + 1]
  const nextHint = lastSet
    ? nextEx
      ? `下一个动作：${exerciseLabel(nextEx)} · ${exerciseSpec(nextEx)}`
      : ''
    : `下一组：第 ${session.setIdx + 1} 组 · ${ex.reps} 个`

  return (
    <section className={`screen workout-screen ${flash ? 'flash' : ''}`}>
      <header className="workout-head">
        <button
          className="ghost"
          onClick={() => {
            if (confirm('提前结束本次训练？')) onSessionChange((s) => finish(s, Date.now()))
          }}
        >
          结束
        </button>
        <div className="ex-meta">
          <div className="w-name">{exerciseLabel(ex)}</div>
          <div className="ex-sub">
            动作 {session.exIdx + 1}/{plan.length} · {exerciseSpec(ex)}
          </div>
        </div>
        <div className="elapsed">{fmtElapsed(now - session.startedAt)}</div>
      </header>

      {ex.note && (
        <div className="note-wrap">
          <span>{ex.note}</span>
        </div>
      )}

      <main className="workout-main">
        <div className="dots">
          {dots.map((cls, i) => (
            <span key={i} className={`dot ${cls}`} />
          ))}
        </div>

        {!isRest ? (
          <div className="center">
            <div className="huge">
              第 <span className="num">{session.setIdx + 1}</span> 组
            </div>
            <div className="sub">共 {ex.sets} 组</div>
            <div className="reps">
              <span className="num">{ex.reps}</span> 个
            </div>
          </div>
        ) : (
          <div className="center">
            <div className="label">组间休息</div>
            <div className={`huge ${remain > 0 && remain <= 5000 ? 'urgent' : ''}`}>{fmtClock(remain)}</div>
            <div className="bar">
              <div
                className="bar-fill"
                style={{ width: `${session.restMs > 0 ? Math.max(0, Math.min(100, (remain / session.restMs) * 100)) : 0}%` }}
              />
            </div>
            <div className="next">{nextHint}</div>
          </div>
        )}
      </main>

      <footer className="bottombar">
        {!isRest ? (
          <button className="primary" onClick={() => act(completeSet)}>
            ✓ 完成第 {session.setIdx + 1} 组
          </button>
        ) : (
          <>
            <button className="primary" onClick={() => act(skipRest)}>跳过休息</button>
            <div className="row">
              <button className="secondary" onClick={() => onSessionChange((s) => addRest(s, 15))}>+15 秒</button>
              <button className="secondary" onClick={() => onSessionChange((s) => addRest(s, 30))}>+30 秒</button>
            </div>
          </>
        )}
        {!isRest && (
          <div className="row">
            <button
              className="ghost"
              disabled={session.history.length === 0}
              onClick={() => onSessionChange((s) => undo(s, Date.now()))}
            >
              ↩ 撤销
            </button>
            <button
              className="ghost"
              onClick={() => {
                if (confirm(`跳过「${exerciseLabel(ex)}」剩余的组？`)) act(skipExercise)
              }}
            >
              跳过本动作
            </button>
          </div>
        )}
      </footer>
    </section>
  )
}
