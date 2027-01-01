import type { Exercise, Session } from './types'

/** 休息刚开始时忽略「跳过休息」，防止双击「完成」直接跳过休息 */
export const SKIP_GUARD_MS = 600
/** 刚进入准备状态时忽略「完成」，防止连点误完成下一组 */
export const READY_GUARD_MS = 500

/**
 * 训练状态机：全部是纯函数，(session, plan, now) -> 新 session。
 * 任何不满足条件的情况（阶段不对、防误触窗口内、下标越界）都原样返回输入，调用方无需先做判断。
 */

export function createSession(now: number): Session {
  return {
    exIdx: 0,
    setIdx: 0,
    phase: 'ready',
    restEndAt: null,
    restMs: 0,
    restStartedAt: null,
    readySince: now,
    startedAt: now,
    finishedAt: null,
    doneCount: 0,
    history: [],
  }
}

/** 完成当前组：进入休息；若是最后一个动作的最后一组则直接结束 */
export function completeSet(s: Session, plan: Exercise[], now: number): Session {
  const ex = plan[s.exIdx]
  if (!ex || s.phase !== 'ready' || now - s.readySince < READY_GUARD_MS) return s
  const setIdx = s.setIdx + 1
  const next: Session = {
    ...s,
    history: [...s.history, { t: 'set', ex: s.exIdx, set: s.setIdx }],
    setIdx,
    doneCount: s.doneCount + 1,
  }
  if (setIdx >= ex.sets && s.exIdx >= plan.length - 1) return finish(next, now)
  return startRest(next, plan, now)
}

/** 休息结束 / 被跳过后推进：下一组，或下一个动作的第 1 组 */
export function advance(s: Session, plan: Exercise[], now: number): Session {
  let { exIdx, setIdx } = s
  const cur = plan[exIdx]
  if (cur && setIdx >= cur.sets) {
    exIdx += 1
    setIdx = 0
  }
  if (exIdx >= plan.length) return finish({ ...s, restEndAt: null }, now)
  return { ...s, exIdx, setIdx, phase: 'ready', restEndAt: null, readySince: now }
}

export function skipRest(s: Session, plan: Exercise[], now: number): Session {
  if (s.phase !== 'rest' || s.restStartedAt === null) return s
  if (now - s.restStartedAt < SKIP_GUARD_MS) return s
  return advance(s, plan, now)
}

/** 休息中加时 */
export function addRest(s: Session, seconds: number): Session {
  if (s.phase !== 'rest' || s.restEndAt === null || s.restStartedAt === null) return s
  const restEndAt = s.restEndAt + seconds * 1000
  return { ...s, restEndAt, restMs: Math.max(s.restMs, restEndAt - s.restStartedAt) }
}

/** 跳过当前动作剩余的组；已做过几组则先休息再进入下一个动作 */
export function skipExercise(s: Session, plan: Exercise[], now: number): Session {
  const ex = plan[s.exIdx]
  if (!ex || s.phase !== 'ready') return s
  const didAny = s.setIdx > 0
  const next: Session = {
    ...s,
    history: [...s.history, { t: 'skip', ex: s.exIdx, set: s.setIdx }],
    setIdx: ex.sets,
  }
  if (s.exIdx >= plan.length - 1) return finish(next, now)
  if (didAny) return startRest(next, plan, now)
  return advance(next, plan, now)
}

/** 撤销上一步（完成一组 / 跳过一个动作），休息中撤销会取消休息 */
export function undo(s: Session, now: number): Session {
  if (s.phase === 'done' || s.history.length === 0) return s
  const last = s.history[s.history.length - 1]
  if (!last) return s
  return {
    ...s,
    phase: 'ready',
    restEndAt: null,
    readySince: now,
    exIdx: last.ex,
    setIdx: last.set,
    doneCount: last.t === 'set' ? s.doneCount - 1 : s.doneCount,
    history: s.history.slice(0, -1),
  }
}

export function finish(s: Session, now: number): Session {
  return { ...s, phase: 'done', restEndAt: null, finishedAt: now }
}

function startRest(s: Session, plan: Exercise[], now: number): Session {
  const ex = plan[s.exIdx]
  if (!ex) return finish(s, now)
  if (ex.restSec <= 0) return advance(s, plan, now)
  return { ...s, phase: 'rest', restMs: ex.restSec * 1000, restStartedAt: now, restEndAt: now + ex.restSec * 1000 }
}

// ---------- 派生数据 ----------

export interface SummaryRow {
  name: string
  sets: number
  done: number
  skipped: boolean
}

export function exerciseLabel(ex: Exercise): string {
  return ex.name || '未命名动作'
}

export function exerciseSpec(ex: Exercise): string {
  return `${ex.sets} 组 × ${ex.reps} 个`
}

/** 完成页的每个动作统计 */
export function summarize(s: Session, plan: Exercise[]): SummaryRow[] {
  const rows: SummaryRow[] = plan.map((ex) => ({ name: exerciseLabel(ex), sets: ex.sets, done: 0, skipped: false }))
  for (const h of s.history) {
    const row = rows[h.ex]
    if (!row) continue
    if (h.t === 'set') row.done += 1
    else row.skipped = true
  }
  return rows
}
