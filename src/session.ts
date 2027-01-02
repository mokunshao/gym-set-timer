import type { Exercise, Session } from './types'

/** 休息刚开始时忽略「跳过休息」，防止双击「完成」直接跳过休息 */
export const SKIP_GUARD_MS = 600
/** 刚进入准备状态时忽略「完成」，防止连点误完成下一组 */
export const READY_GUARD_MS = 500

/**
 * 训练状态机：全部是纯函数，(session, plan, now) -> 新 session。
 * 动作不要求按计划顺序做（器械被占用可以先做别的），进度按动作 id 归集，
 * 只要计划里所有动作都做完 / 被跳过，训练就结束。
 * 任何不满足条件的情况（阶段不对、防误触窗口内、动作用完了）都原样返回输入，调用方无需先做判断。
 */

export function createSession(now: number, plan: Exercise[]): Session {
  return {
    activeExId: plan[0]?.id ?? '',
    phase: 'ready',
    restEndAt: null,
    restMs: 0,
    restStartedAt: null,
    readySince: now,
    startedAt: now,
    finishedAt: null,
    history: [],
  }
}

// ---------- 进度推导 ----------

export interface PlanProgress {
  ex: Exercise
  /** 已完成的组数 */
  done: number
  /** 是否主动跳过了剩余组 */
  skipped: boolean
  /** 已做完（做完或跳过），后续不再需要安排 */
  complete: boolean
}

/** 把打卡记录按动作 id 归集 */
function tally(s: Session): Map<string, { done: number; skipped: boolean }> {
  const map = new Map<string, { done: number; skipped: boolean }>()
  for (const h of s.history) {
    const cur = map.get(h.exId) ?? { done: 0, skipped: false }
    if (h.t === 'set') cur.done += 1
    else cur.skipped = true
    map.set(h.exId, cur)
  }
  return map
}

/** 按计划顺序给出每个动作的进度 */
export function planProgress(s: Session, plan: Exercise[]): PlanProgress[] {
  const map = tally(s)
  return plan.map((ex) => {
    const p = map.get(ex.id)
    const done = Math.min(p?.done ?? 0, ex.sets)
    const skipped = p?.skipped ?? false
    return { ex, done, skipped, complete: skipped || done >= ex.sets }
  })
}

/** 计划的总组数 */
export function totalSets(plan: Exercise[]): number {
  return plan.reduce((n, ex) => n + ex.sets, 0)
}

/** 已完成的组数（只算计划里还在的动作） */
export function completedSets(s: Session, plan: Exercise[]): number {
  return planProgress(s, plan).reduce((n, p) => n + p.done, 0)
}

/** 计划是否已全部完成，可以收工 */
export function isAllComplete(s: Session, plan: Exercise[]): boolean {
  return plan.length > 0 && planProgress(s, plan).every((p) => p.complete)
}

/**
 * 当前动作还有组没做就继续它；否则按计划顺序找下一个没做完的动作（末尾回到开头）。
 * 全部做完返回 null。
 */
export function nextTarget(s: Session, plan: Exercise[]): Exercise | null {
  const progress = planProgress(s, plan)
  const active = plan.findIndex((e) => e.id === s.activeExId)
  const cur = progress[active]
  if (cur && !cur.complete) return cur.ex
  for (let k = 1; k <= plan.length; k++) {
    const p = progress[(active + k) % plan.length]
    if (p && !p.complete) return p.ex
  }
  return null
}

// ---------- 状态迁移 ----------

/** 完成当前组：进入休息；全部动作都做完则直接结束 */
export function completeSet(s: Session, plan: Exercise[], now: number): Session {
  if (s.phase !== 'ready' || now - s.readySince < READY_GUARD_MS) return s
  const cur = planProgress(s, plan).find((p) => p.ex.id === s.activeExId)
  if (!cur || cur.complete) return s
  const next: Session = { ...s, history: [...s.history, { t: 'set', exId: cur.ex.id }] }
  if (isAllComplete(next, plan)) return finish(next, now)
  return startRest(next, plan, cur.ex, now)
}

/** 休息结束 / 被跳过后推进到下一组，或下一个还没做完的动作 */
export function advance(s: Session, plan: Exercise[], now: number): Session {
  const target = nextTarget(s, plan)
  if (!target) return finish({ ...s, restEndAt: null, restStartedAt: null }, now)
  return { ...s, activeExId: target.id, phase: 'ready', restEndAt: null, restStartedAt: null, readySince: now }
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

/** 跳过当前动作剩余的组；已做过几组则先休息，再去找下一个动作 */
export function skipExercise(s: Session, plan: Exercise[], now: number): Session {
  if (s.phase !== 'ready') return s
  const cur = planProgress(s, plan).find((p) => p.ex.id === s.activeExId)
  if (!cur || cur.complete) return s
  const next: Session = { ...s, history: [...s.history, { t: 'skip', exId: cur.ex.id }] }
  if (isAllComplete(next, plan)) return finish(next, now)
  if (cur.done > 0) return startRest(next, plan, cur.ex, now)
  return advance(next, plan, now)
}

/** 手动切换当前动作（器械被占用时先做别的），进行中的休息会被取消 */
export function switchExercise(s: Session, plan: Exercise[], exId: string, now: number): Session {
  if (s.phase === 'done' || s.activeExId === exId) return s
  if (!plan.some((e) => e.id === exId)) return s
  return { ...s, activeExId: exId, phase: 'ready', restEndAt: null, restStartedAt: null, readySince: now }
}

/** 计划被改动后校正会话：当前动作被删 / 已做完时自动换到下一个没做完的动作 */
export function syncPlan(s: Session, plan: Exercise[], now: number): Session {
  if (s.phase !== 'ready') return s
  const progress = planProgress(s, plan)
  const cur = progress.find((p) => p.ex.id === s.activeExId)
  if (cur && !cur.complete) return s
  const target = progress.find((p) => !p.complete)
  if (!target) return finish({ ...s, restEndAt: null, restStartedAt: null }, now)
  return { ...s, activeExId: target.ex.id, readySince: now }
}

/** 训练已结束但计划里又加了没做的动作时，接着练 */
export function resume(s: Session, plan: Exercise[], now: number): Session {
  if (s.phase !== 'done') return s
  const target = planProgress(s, plan).find((p) => !p.complete)
  if (!target) return s
  return {
    ...s,
    phase: 'ready',
    finishedAt: null,
    activeExId: target.ex.id,
    restEndAt: null,
    restStartedAt: null,
    readySince: now,
  }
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
    restStartedAt: null,
    readySince: now,
    activeExId: last.exId,
    history: s.history.slice(0, -1),
  }
}

export function finish(s: Session, now: number): Session {
  return { ...s, phase: 'done', restEndAt: null, finishedAt: now }
}

function startRest(s: Session, plan: Exercise[], ex: Exercise, now: number): Session {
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

/** 休息中提示下一步做什么（可能已经换到另一个动作了） */
export function upNextText(s: Session, plan: Exercise[]): string {
  const target = nextTarget(s, plan)
  if (!target) return '全部动作已完成'
  const done = planProgress(s, plan).find((p) => p.ex.id === target.id)?.done ?? 0
  if (target.id === s.activeExId) return `下一组：第 ${done + 1} 组 · ${target.reps} 个`
  return `下一个动作：${exerciseLabel(target)} · ${exerciseSpec(target)}`
}

/** 完成页的每个动作统计 */
export function summarize(s: Session, plan: Exercise[]): SummaryRow[] {
  return planProgress(s, plan).map((p) => ({
    name: exerciseLabel(p.ex),
    sets: p.ex.sets,
    done: p.done,
    skipped: p.skipped,
  }))
}
