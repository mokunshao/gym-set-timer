import { useCallback, useEffect, useRef, useState } from 'react'
import { useNow } from '../hooks/useNow'
import { useRestPip, type PipSnapshot } from '../hooks/useRestPip'
import { useWakeLock } from '../hooks/useWakeLock'
import {
  addRest, advance, completeSet, exerciseLabel, finish, planProgress, skipExercise, skipRest,
  switchExercise, undo, upNextText,
} from '../session'
import { fmtClock, fmtElapsed } from '../parser'
import type { Exercise, Session } from '../types'

interface WorkoutScreenProps {
  plan: Exercise[]
  session: Session
  onSessionChange: (updater: (s: Session) => Session) => void
  /** 休息结束时的提示（响铃 + 震动 + 不在前台时的系统通知），参数是通知正文 */
  onCue: (message: string) => void
  /** 回计划页添加 / 调整动作 */
  onOpenPlan: () => void
  /** 通知自检 / 申请权限的入口 */
  onNotify: () => void
  /** 权限已拿到（按钮文案变成「测试」） */
  notifyReady: boolean
  /** 轻提示（画中画开不了之类） */
  onToast: (msg: string) => void
}

export function WorkoutScreen({
  plan, session, onSessionChange, onCue, onOpenPlan, onNotify, notifyReady, onToast,
}: WorkoutScreenProps) {
  const now = useNow(true)
  useWakeLock(true)

  const [flash, setFlash] = useState(false)
  const flashTimer = useRef<number | null>(null)

  const progress = planProgress(session, plan)
  const activeIdx = plan.findIndex((e) => e.id === session.activeExId)
  const ex = plan[activeIdx]
  const cur = progress[activeIdx]
  const totalDone = progress.reduce((n, p) => n + p.done, 0)
  const totalSets = progress.reduce((n, p) => n + p.ex.sets, 0)

  const isRest = session.phase === 'rest'
  const remain = session.restEndAt === null ? 0 : session.restEndAt - now

  // 用 ref 拿到最新的 session / plan，供键盘等副作用使用
  const sessionRef = useRef(session)
  sessionRef.current = session
  const planRef = useRef(plan)
  planRef.current = plan

  // 画中画的显示内容：用 ref 读最新数据，切到别的 app 后小窗也能自己往下走
  const pipSnapshot = useCallback((): PipSnapshot => {
    const s = sessionRef.current
    const p = planRef.current
    const idx = p.findIndex((e) => e.id === s.activeExId)
    const cur = p[idx]
    const curProgress = planProgress(s, p)[idx]
    if (!cur || !curProgress) {
      return { label: '训练', main: '--:--', sub: '', ratio: 0, urgent: false }
    }
    if (s.phase === 'rest' && s.restEndAt !== null) {
      const left = Math.max(0, s.restEndAt - Date.now())
      return {
        label: '组间休息',
        main: fmtClock(left),
        sub: upNextText(s, p),
        ratio: s.restMs > 0 ? left / s.restMs : 0,
        urgent: left > 0 && left <= 5000,
      }
    }
    return {
      label: exerciseLabel(cur),
      main: `第 ${curProgress.done + 1} 组`,
      sub: `共 ${cur.sets} 组 × ${cur.reps} 个`,
      ratio: 0,
      urgent: false,
    }
  }, [])
  const pip = useRestPip(pipSnapshot)

  const togglePip = useCallback(async () => {
    const r = await pip.toggle()
    if (!r.ok) onToast(`${r.reason ?? '画中画打不开'}，可以改用通知提醒`)
  }, [pip, onToast])

  const fireCue = useCallback(() => {
    // 页面不在前台时，这条文案会变成系统通知的正文
    onCue(upNextText(sessionRef.current, planRef.current))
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

  if (!ex || !cur) return null

  const dots = Array.from({ length: ex.sets }, (_, i) =>
    i < cur.done ? 'done' : i === cur.done ? 'current' : '',
  )

  // 休息中提示下一步会做什么（动作可能已经换了一个）
  const nextHint = upNextText(session, plan)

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
            动作 {activeIdx + 1}/{plan.length} · 全课 {totalDone}/{totalSets} 组
          </div>
        </div>
        <div className="elapsed">{fmtElapsed(now - session.startedAt)}</div>
      </header>

      <div className="ex-strip">
        {progress.map((p) => (
          <button
            key={p.ex.id}
            className={`chip${p.ex.id === session.activeExId ? ' active' : ''}${p.complete ? ' done' : ''}`}
            disabled={p.complete}
            onClick={() => act((s, curPlan, t) => switchExercise(s, curPlan, p.ex.id, t))}
          >
            <span className="chip-name">{exerciseLabel(p.ex)}</span>
            <span className="chip-num">
              {p.done}/{p.ex.sets}
            </span>
          </button>
        ))}
        <button className="chip add" onClick={onOpenPlan}>＋ 动作</button>
      </div>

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
              第 <span className="num">{cur.done + 1}</span> 组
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
            ✓ 完成第 {cur.done + 1} 组
          </button>
        ) : (
          <>
            <button className="primary" onClick={() => act(skipRest)}>跳过休息</button>
            <div className="row">
              <button className="secondary" onClick={() => onSessionChange((s) => addRest(s, 15))}>+15 秒</button>
              <button className="secondary" onClick={() => onSessionChange((s) => addRest(s, 30))}>+30 秒</button>
              <button className="secondary" onClick={() => void togglePip()}>
                {pip.active ? '📺 关闭' : '📺 小窗'}
              </button>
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
            <button className="ghost" onClick={onNotify}>
              {notifyReady ? '🔔 测试' : '🔔 通知'}
            </button>
            <button
              className="ghost"
              onClick={() => {
                if (confirm(`「${exerciseLabel(ex)}」剩下的组不做了？`)) act(skipExercise)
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
