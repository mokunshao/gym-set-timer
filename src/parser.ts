import { DEFAULT_REST, LIMITS, type Exercise } from './types'

export const uid = (): string => Math.random().toString(36).slice(2, 10)

export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** 清洗一个动作对象（来自输入或 localStorage，字段可能是任意类型）；组数/个数非法则返回 null */
export function normalizeExercise(
  raw: Partial<Record<keyof Exercise, unknown>> | null | undefined,
): Exercise | null {
  if (!raw || typeof raw !== 'object') return null
  const sets = clampInt(raw.sets, LIMITS.sets[0], LIMITS.sets[1], NaN)
  const reps = clampInt(raw.reps, LIMITS.reps[0], LIMITS.reps[1], NaN)
  if (Number.isNaN(sets) || Number.isNaN(reps)) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    name: String(raw.name ?? '').trim(),
    sets,
    reps,
    restSec: clampInt(raw.restSec, LIMITS.restSec[0], LIMITS.restSec[1], DEFAULT_REST),
    note: String(raw.note ?? '').trim(),
  }
}

export function createExercise(partial: Partial<Exercise> = {}): Exercise {
  return normalizeExercise({ name: '', sets: 4, reps: 8, restSec: DEFAULT_REST, note: '', ...partial })!
}

/**
 * 解析一行「名称 + 组数x个数」，可带「/休息秒数」：
 *   杠铃深蹲4x8 / 腿举5x8rm（5秒离心） / 卧推4×10/120 / 1. 腿屈伸 4 x 12
 * 无法识别时返回 null。
 */
export function parseLine(line: string): Exercise | null {
  const m = line
    .trim()
    .match(/^(.*?)\s*(\d+)\s*[xX×*＊]\s*(\d+)(?:\s*[/／]\s*(\d{1,3}))?\s*(.*)$/)
  if (!m) return null
  // 正则保证了 1/2/3/5 组一定存在；第 4 组（休息秒数）是可选的
  const g = (i: number): string => m[i] ?? ''
  // 行首的「1.」「2、」「3)」是序号，清掉；但「45度背屈伸」这种数字是名称的一部分，要保留
  const name = g(1).replace(/^[\s\-–—•·・]*(?:\d+[.、）)]\s*)+/, '').trim()
  const note = g(5).replace(/^[rR][mM]\s*/, '').replace(/^[,，:：;；\-—]+/, '').trim()
  return normalizeExercise({ name, sets: g(2), reps: g(3), restSec: m[4] ?? DEFAULT_REST, note })
}

/** 解析多行文本；返回解析成功的动作和跳过的行数 */
export function parsePlanText(text: string): { exercises: Exercise[]; skipped: number } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const exercises: Exercise[] = []
  for (const line of lines) {
    const ex = parseLine(line)
    if (ex) exercises.push(ex)
  }
  return { exercises, skipped: lines.length - exercises.length }
}

// ---------- 格式化 ----------

const pad = (n: number) => String(n).padStart(2, '0')

/** 倒计时显示 m:ss，向上取整（90.0s → 1:30，89.0s → 1:29） */
export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** 已用时 m:ss 或 h:mm:ss */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** 常用动作名称，供输入框自动补全 */
export const EXERCISE_NAMES = [
  '杠铃深蹲', '史密斯深蹲', '腿举', '腿屈伸', '腿弯举', '哑铃直腿硬拉', '罗马尼亚硬拉', '硬拉',
  '臀桥', '臀推', '保加利亚分腿蹲', '箭步蹲', '卧推', '上斜卧推', '下斜卧推', '哑铃卧推',
  '哑铃飞鸟', '蝴蝶机夹胸', '双杠臂屈伸', '俯卧撑', '引体向上', '高位下拉', '杠铃划船', '哑铃划船',
  '坐姿划船', '直臂下压', '耸肩', '推肩', '侧平举', '前平举', '面拉', '弯举', '锤式弯举',
  '三头下压', '三头屈伸', '卷腹', '平板支撑', '提踵', '农夫行走',
]
