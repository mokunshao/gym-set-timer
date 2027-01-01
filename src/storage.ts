import { normalizeExercise } from './parser'
import type { AppState, Session, Template } from './types'

const STORAGE_KEY = 'gymSetTimer.v1'

/** 首次打开时预置的示例计划 */
const SAMPLE_PLAN = [
  { name: '杠铃深蹲', sets: 4, reps: 8 },
  { name: '腿举', sets: 5, reps: 8, note: '5秒离心' },
  { name: '史密斯深蹲', sets: 4, reps: 8 },
  { name: '腿屈伸', sets: 4, reps: 12 },
  { name: '哑铃直腿硬拉', sets: 4, reps: 8 },
  { name: '器械腿弯举', sets: 5, reps: 8 },
]

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** 校验恢复的会话是否仍可用；已完成的训练返回 null（下次打开从计划页开始） */
function reviveSession(raw: unknown, planLength: number): Session | null {
  if (!isObj(raw) || !Array.isArray(raw.history)) return null
  if (raw.phase !== 'ready' && raw.phase !== 'rest') return null
  const exIdx = raw.exIdx
  const setIdx = raw.setIdx
  if (typeof exIdx !== 'number' || typeof setIdx !== 'number') return null
  if (exIdx < 0 || exIdx >= planLength || setIdx < 0) return null
  if (raw.phase === 'rest' && typeof raw.restEndAt !== 'number') return null

  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback)
  return {
    exIdx,
    setIdx,
    phase: raw.phase,
    restEndAt: raw.phase === 'rest' ? (raw.restEndAt as number) : null,
    restMs: num(raw.restMs, 0),
    restStartedAt: typeof raw.restStartedAt === 'number' ? raw.restStartedAt : null,
    readySince: num(raw.readySince, 0),
    startedAt: num(raw.startedAt, Date.now()),
    finishedAt: null,
    doneCount: num(raw.doneCount, 0),
    history: raw.history.filter(
      (h): h is Session['history'][number] =>
        isObj(h) && (h.t === 'set' || h.t === 'skip') && typeof h.ex === 'number' && typeof h.set === 'number',
    ),
  }
}

function reviveTemplate(raw: unknown): Template | null {
  if (!isObj(raw) || !Array.isArray(raw.plan)) return null
  const plan = raw.plan.map(normalizeExercise).filter((e): e is NonNullable<typeof e> => e !== null)
  if (!plan.length) return null
  return {
    id: typeof raw.id === 'string' ? raw.id : Math.random().toString(36).slice(2, 10),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : '未命名',
    plan,
  }
}

export function loadState(): AppState {
  const state: AppState = { plan: [], templates: [], session: null }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const saved: unknown = JSON.parse(raw)
      if (isObj(saved)) {
        if (Array.isArray(saved.plan)) {
          state.plan = saved.plan.map(normalizeExercise).filter((e): e is NonNullable<typeof e> => e !== null)
        }
        if (Array.isArray(saved.templates)) {
          state.templates = saved.templates.map(reviveTemplate).filter((t): t is Template => t !== null)
        }
        state.session = reviveSession(saved.session, state.plan.length)
      }
    }
  } catch (e) {
    console.warn('读取本地数据失败', e)
  }
  if (!state.plan.length) {
    state.plan = SAMPLE_PLAN.map((p) => normalizeExercise({ ...p, restSec: 90 })).filter((e): e is NonNullable<typeof e> => e !== null)
  }
  return state
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch (e) {
    console.warn('保存失败', e)
  }
}
