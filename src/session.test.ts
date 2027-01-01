import { describe, expect, it } from 'vitest'
import {
  advance, completeSet, createSession, finish, READY_GUARD_MS, skipExercise, skipRest,
  summarize, undo, SKIP_GUARD_MS,
} from './session'
import { addRest } from './session'
import type { Exercise } from './types'

const ex = (name: string, sets: number, reps = 8, restSec = 90): Exercise => ({
  id: name, name, sets, reps, restSec, note: '',
})

// 两个动作：A 4 组，B 5 组；休息 90 秒
const plan = [ex('A', 4), ex('B', 5)]
const T0 = 1_000_000

/** 从当前 ready 状态起，完成 n 组（每组之间等待足够长时间绕过防误触保护） */
function completeSets(s: ReturnType<typeof createSession>, n: number) {
  let cur = s
  let now = s.readySince
  for (let i = 0; i < n; i++) {
    now += READY_GUARD_MS + 1
    cur = completeSet(cur, plan, now)
    if (cur.phase === 'rest') {
      now += SKIP_GUARD_MS + 1
      cur = skipRest(cur, plan, now)
    }
  }
  return cur
}

describe('completeSet', () => {
  it('完成后进入休息，记录历史并累加完成数', () => {
    const s = completeSet(createSession(T0), plan, T0 + READY_GUARD_MS + 1)
    expect(s.phase).toBe('rest')
    expect(s.setIdx).toBe(1)
    expect(s.doneCount).toBe(1)
    expect(s.history).toEqual([{ t: 'set', ex: 0, set: 0 }])
    expect(s.restEndAt).toBe(T0 + READY_GUARD_MS + 1 + 90_000)
    expect(s.restMs).toBe(90_000)
  })

  it('刚进入准备状态时忽略（防连点）', () => {
    const s = createSession(T0)
    expect(completeSet(s, plan, T0 + READY_GUARD_MS - 1)).toBe(s)
  })

  it('休息中不能完成', () => {
    const resting = completeSet(createSession(T0), plan, T0 + READY_GUARD_MS + 1)
    expect(completeSet(resting, plan, T0 + 10_000)).toBe(resting)
  })

  it('休息时间为 0 时直接进入下一组', () => {
    const noRest = [ex('A', 3, 8, 0)]
    const s = completeSet(createSession(T0), noRest, T0 + READY_GUARD_MS + 1)
    expect(s.phase).toBe('ready')
    expect(s.setIdx).toBe(1)
    expect(s.restEndAt).toBeNull()
  })

  it('完成最后一个动作的最后一组时直接结束', () => {
    let s = createSession(T0)
    s = completeSets(s, 4 + 5)
    expect(s.phase).toBe('done')
    expect(s.doneCount).toBe(9)
    expect(s.finishedAt).toBeGreaterThan(T0)
    expect(s.restEndAt).toBeNull()
  })

  it('完成非最后一个动作的最后一组时进入休息，休息后切到下一个动作', () => {
    const did3 = completeSets(createSession(T0), 3)
    const s = completeSet(did3, plan, did3.readySince + READY_GUARD_MS + 1)
    expect(s.phase).toBe('rest')
    expect(s.exIdx).toBe(0)
    expect(s.setIdx).toBe(4)
    expect(s.doneCount).toBe(4)
    const next = advance(s, plan, T0 + 60_000)
    expect(next.phase).toBe('ready')
    expect(next.exIdx).toBe(1)
    expect(next.setIdx).toBe(0)
  })
})

describe('skipRest', () => {
  const started = completeSet(createSession(T0), plan, T0 + READY_GUARD_MS + 1)
  const tStart = started.restStartedAt!

  it('休息刚开始时忽略（防双击）', () => {
    expect(skipRest(started, plan, tStart + SKIP_GUARD_MS - 1)).toBe(started)
  })

  it('之后可以跳过并进入下一组', () => {
    const s = skipRest(started, plan, tStart + SKIP_GUARD_MS + 1)
    expect(s.phase).toBe('ready')
    expect(s.setIdx).toBe(1)
    expect(s.restEndAt).toBeNull()
  })

  it('非休息状态忽略', () => {
    const s = createSession(T0)
    expect(skipRest(s, plan, T0 + 5000)).toBe(s)
  })
})

describe('addRest', () => {
  it('延长休息结束时间，进度条总时长同步', () => {
    const started = completeSet(createSession(T0), plan, T0 + READY_GUARD_MS + 1)
    const s = addRest(started, 30)
    expect(s.restEndAt).toBe(started.restEndAt! + 30_000)
    expect(s.restMs).toBe(120_000)
  })

  it('非休息状态忽略', () => {
    const s = createSession(T0)
    expect(addRest(s, 30)).toBe(s)
  })
})

describe('skipExercise', () => {
  it('一组都没做：直接进入下一个动作', () => {
    const s = skipExercise(createSession(T0), plan, T0)
    expect(s.phase).toBe('ready')
    expect(s.exIdx).toBe(1)
    expect(s.setIdx).toBe(0)
    expect(s.history).toEqual([{ t: 'skip', ex: 0, set: 0 }])
    expect(s.doneCount).toBe(0)
  })

  it('做过几组：先休息，再进入下一个动作', () => {
    const did2 = completeSets(createSession(T0), 2)
    const s = skipExercise(did2, plan, T0 + 100_000)
    expect(s.phase).toBe('rest')
    expect(s.exIdx).toBe(0)
    expect(s.setIdx).toBe(4)
    expect(s.history.at(-1)).toEqual({ t: 'skip', ex: 0, set: 2 })
    const next = advance(s, plan, T0 + 200_000)
    expect(next.exIdx).toBe(1)
    expect(next.setIdx).toBe(0)
  })

  it('跳过最后一个动作时结束训练', () => {
    const atLast = skipExercise(createSession(T0), plan, T0)
    const s = skipExercise(atLast, plan, T0 + 1000)
    expect(s.phase).toBe('done')
  })
})

describe('undo', () => {
  it('休息中撤销：取消休息回到上一组，完成数减一', () => {
    const resting = completeSet(createSession(T0), plan, T0 + READY_GUARD_MS + 1)
    const s = undo(resting, T0 + 5000)
    expect(s.phase).toBe('ready')
    expect(s.setIdx).toBe(0)
    expect(s.doneCount).toBe(0)
    expect(s.history).toEqual([])
    expect(s.restEndAt).toBeNull()
  })

  it('撤销跨动作：从动作 B 回到动作 A 的最后一组', () => {
    const onB = completeSets(createSession(T0), 4)
    expect(onB.exIdx).toBe(1)
    const s = undo(onB, T0 + 500_000)
    expect(s.exIdx).toBe(0)
    expect(s.setIdx).toBe(3)
    expect(s.phase).toBe('ready')
    expect(s.doneCount).toBe(3)
  })

  it('撤销「跳过动作」回到被跳过的动作', () => {
    const did2 = completeSets(createSession(T0), 2)
    const skipped = skipExercise(did2, plan, T0 + 100_000)
    const s = undo(skipped, T0 + 100_001)
    expect(s.exIdx).toBe(0)
    expect(s.setIdx).toBe(2)
    expect(s.doneCount).toBe(2)
  })

  it('没有历史或已结束时忽略', () => {
    const fresh = createSession(T0)
    expect(undo(fresh, T0)).toBe(fresh)
    const done = finish(fresh, T0)
    expect(undo(done, T0)).toBe(done)
  })
})

describe('summarize', () => {
  it('统计每个动作的完成数和跳过标记', () => {
    let s = completeSets(createSession(T0), 2)
    s = skipExercise(s, plan, T0 + 100_000)
    s = advance(s, plan, T0 + 200_000)
    s = completeSets(s, 1)
    expect(summarize(s, plan)).toEqual([
      { name: 'A', sets: 4, done: 2, skipped: true },
      { name: 'B', sets: 5, done: 1, skipped: false },
    ])
  })
})
