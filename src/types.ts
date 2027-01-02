/** 一个动作（计划里的一项） */
export interface Exercise {
  id: string
  name: string
  /** 组数 */
  sets: number
  /** 每组个数 */
  reps: number
  /** 组间休息秒数 */
  restSec: number
  /** 备注，如「5秒离心」 */
  note: string
}

/** 保存的训练模板 */
export interface Template {
  id: string
  name: string
  plan: Exercise[]
}

export type HistoryEntry =
  | { t: 'set'; exId: string }
  | { t: 'skip'; exId: string }

/**
 * 一次训练会话。phase 为 'done' 时 finishedAt 非空。
 * 进度不按下标顺序保存，而是按动作 id 记录：动作可以任意顺序做，
 * 计划也可以在训练中增删，最终所有动作都完成 / 跳过才算结束。
 */
export interface Session {
  /** 当前正在做的动作 id */
  activeExId: string
  phase: 'ready' | 'rest' | 'done'
  /** 休息结束的时间戳（ms），仅 rest 阶段有值 */
  restEndAt: number | null
  /** 本段休息的总时长（ms），用于进度条 */
  restMs: number
  /** 本段休息开始的时间戳（ms） */
  restStartedAt: number | null
  /** 进入当前 ready 状态的时间戳，用于防连点误触 */
  readySince: number
  startedAt: number
  finishedAt: number | null
  /** 打卡记录，每个动作的完成组数 / 是否跳过都由它推导 */
  history: HistoryEntry[]
}

/** 持久化到 localStorage 的全部状态 */
export interface AppState {
  plan: Exercise[]
  templates: Template[]
  session: Session | null
}

export const LIMITS = {
  sets: [1, 50],
  reps: [1, 999],
  restSec: [0, 1800],
} as const

export const DEFAULT_REST = 90
