import { describe, expect, it } from 'vitest'
import {
  advance, completeSet, completedSets, createSession, finish, isAllComplete, nextTarget,
  planProgress, READY_GUARD_MS, resume, skipExercise, skipRest, SKIP_GUARD_MS, summarize,
  switchExercise, syncPlan, undo,
} from './session'
import { addRest } from './session'
import type { Exercise } from './types'

const ex = (id: string, sets: number, reps = 8, restSec = 90): Exercise => ({
  id, name: id, sets, reps, restSec, note: '',
})

// 两个动作：A 4 组，B 5 组；休息 90 秒
const A = ex('A', 4)
const B = ex('B', 5)
const plan = [A, B]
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

/** 等到休息结束（走完倒计时），再推进 */
function restOver(s: ReturnType<typeof createSession>, at: number) {
  return advance(s, plan, at)
}

describe('completeSet', () => {
  it('完成后进入休息，记录打卡并按动作 id 累计', () => {
    const s = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
    expect(s.phase).toBe('rest')
    expect(s.activeExId).toBe('A')
    expect(s.history).toEqual([{ t: 'set', exId: 'A' }])
    expect(completedSets(s, plan)).toBe(1)
    expect(s.restEndAt).toBe(T0 + READY_GUARD_MS + 1 + 90_000)
    expect(s.restMs).toBe(90_000)
  })

  it('刚进入准备状态时忽略（防连点）', () => {
    const s = createSession(T0, plan)
    expect(completeSet(s, plan, T0 + READY_GUARD_MS - 1)).toBe(s)
  })

  it('休息中不能完成', () => {
    const resting = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
    expect(completeSet(resting, plan, T0 + 10_000)).toBe(resting)
  })

  it('休息时间为 0 时直接进入下一组', () => {
    const noRest = [ex('A', 3, 8, 0)]
    const s = completeSet(createSession(T0, noRest), noRest, T0 + READY_GUARD_MS + 1)
    expect(s.phase).toBe('ready')
    expect(completedSets(s, noRest)).toBe(1)
    expect(s.restEndAt).toBeNull()
  })

  it('所有动作都做完时才结束，而不是做完最后一个动作', () => {
    const s = completeSets(createSession(T0, plan), 4 + 5)
    expect(s.phase).toBe('done')
    expect(completedSets(s, plan)).toBe(9)
    expect(s.finishedAt).toBeGreaterThan(T0)
    expect(s.restEndAt).toBeNull()
  })

  it('一个动作做完后休息结束会切到下一个没做完的动作', () => {
    const did3 = completeSets(createSession(T0, plan), 3)
    const s = completeSet(did3, plan, did3.readySince + READY_GUARD_MS + 1)
    expect(s.phase).toBe('rest')
    expect(s.activeExId).toBe('A')
    expect(completedSets(s, plan)).toBe(4)
    const next = restOver(s, T0 + 60_000)
    expect(next.phase).toBe('ready')
    expect(next.activeExId).toBe('B')
  })
})

describe('乱序训练', () => {
  it('器械被占用：先做 B，全部组做完后自动回到没做完的 A', () => {
    let s = switchExercise(createSession(T0, plan), plan, 'B', T0)
    s = completeSets(s, 5)
    // B 做完了，A 一组没做，训练不能结束
    expect(s.phase).not.toBe('done')
    expect(s.activeExId).toBe('A')
    expect(completedSets(s, plan)).toBe(5)

    s = completeSets(s, 4)
    expect(s.phase).toBe('done')
    expect(completedSets(s, plan)).toBe(9)
    expect(summarize(s, plan)).toEqual([
      { name: 'A', sets: 4, done: 4, skipped: false },
      { name: 'B', sets: 5, done: 5, skipped: false },
    ])
  })

  it('交错做：A1 → B1 → A2，进度各算各的', () => {
    let s = createSession(T0, plan)
    s = completeSets(s, 1) // A 第 1 组
    s = switchExercise(completeSets(s, 0), plan, 'B', T0 + 10_000)
    expect(s.activeExId).toBe('B')
    s = completeSets(s, 1) // B 第 1 组
    s = switchExercise(s, plan, 'A', T0 + 20_000)
    s = completeSets(s, 1) // A 第 2 组
    const rows = planProgress(s, plan)
    expect(rows.map((r) => r.done)).toEqual([2, 1])
  })

  it('切换动作会取消进行中的休息', () => {
    const resting = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
    const s = switchExercise(resting, plan, 'B', T0 + 5_000)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('B')
    expect(s.restEndAt).toBeNull()
  })

  it('不能切到不存在的动作', () => {
    const s = createSession(T0, plan)
    expect(switchExercise(s, plan, 'X', T0 + 5000)).toBe(s)
  })

  it('nextTarget 跳过已完成的动作', () => {
    const s = completeSets(createSession(T0, plan), 4)
    expect(nextTarget(s, plan)?.id).toBe('B')
  })
})

describe('skipRest', () => {
  const started = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
  const tStart = started.restStartedAt!

  it('休息刚开始时忽略（防双击）', () => {
    expect(skipRest(started, plan, tStart + SKIP_GUARD_MS - 1)).toBe(started)
  })

  it('之后可以跳过并进入下一组', () => {
    const s = skipRest(started, plan, tStart + SKIP_GUARD_MS + 1)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('A')
    expect(s.restEndAt).toBeNull()
  })

  it('非休息状态忽略', () => {
    const s = createSession(T0, plan)
    expect(skipRest(s, plan, T0 + 5000)).toBe(s)
  })
})

describe('addRest', () => {
  it('延长休息结束时间，进度条总时长同步', () => {
    const started = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
    const s = addRest(started, 30)
    expect(s.restEndAt).toBe(started.restEndAt! + 30_000)
    expect(s.restMs).toBe(120_000)
  })

  it('非休息状态忽略', () => {
    const s = createSession(T0, plan)
    expect(addRest(s, 30)).toBe(s)
  })
})

describe('skipExercise', () => {
  it('一组都没做：直接进入下一个动作', () => {
    const s = skipExercise(createSession(T0, plan), plan, T0)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('B')
    expect(s.history).toEqual([{ t: 'skip', exId: 'A' }])
    expect(completedSets(s, plan)).toBe(0)
  })

  it('做过几组：先休息，再进入下一个动作', () => {
    const did2 = completeSets(createSession(T0, plan), 2)
    const s = skipExercise(did2, plan, T0 + 100_000)
    expect(s.phase).toBe('rest')
    expect(s.history.at(-1)).toEqual({ t: 'skip', exId: 'A' })
    const next = restOver(s, T0 + 200_000)
    expect(next.activeExId).toBe('B')
  })

  it('把剩下的动作都跳过才结束训练', () => {
    let s = skipExercise(createSession(T0, plan), plan, T0)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('B')
    s = skipExercise(s, plan, T0 + 1000)
    expect(s.phase).toBe('done')
  })

  it('跳过的动作视为已完成，不再要求补做', () => {
    const s = skipExercise(createSession(T0, plan), plan, T0)
    expect(planProgress(s, plan)[0]).toMatchObject({ done: 0, skipped: true, complete: true })
  })
})

describe('计划改动', () => {
  it('训练中加动作：不会误判结束，并且下一轮轮到新动作', () => {
    let s = completeSets(createSession(T0, plan), 9)
    expect(s.phase).toBe('done')
    const bigger = [...plan, ex('C', 3)]
    s = resume(s, bigger, T0 + 500_000)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('C')
    expect(isAllComplete(s, bigger)).toBe(false)
  })

  it('计划里全做完了，resume 不生效', () => {
    const done = completeSets(createSession(T0, plan), 9)
    expect(resume(done, plan, T0 + 500_000)).toBe(done)
  })

  it('当前动作被删掉时自动换到没做完的动作', () => {
    const s = completeSets(createSession(T0, plan), 2)
    const next = syncPlan(s, [B], T0 + 100_000)
    expect(next.activeExId).toBe('B')
    expect(next.phase).toBe('ready')
  })

  it('剩下的动作都做完了就结束本次训练', () => {
    const s = completeSets(createSession(T0, plan), 4)
    const next = syncPlan(s, [A], T0 + 100_000)
    expect(next.phase).toBe('done')
  })

  it('改小已完成组数时不会超过组数', () => {
    const s = completeSets(createSession(T0, plan), 4)
    const smaller = [{ ...A, sets: 2 }, B]
    expect(planProgress(s, smaller)[0]).toMatchObject({ done: 2, complete: true })
  })
})

describe('undo', () => {
  it('休息中撤销：取消休息，回到上一组的动作', () => {
    const resting = completeSet(createSession(T0, plan), plan, T0 + READY_GUARD_MS + 1)
    const s = undo(resting, T0 + 5000)
    expect(s.phase).toBe('ready')
    expect(s.activeExId).toBe('A')
    expect(completedSets(s, plan)).toBe(0)
    expect(s.history).toEqual([])
    expect(s.restEndAt).toBeNull()
  })

  it('撤销跨动作：从 B 回到 A 的最后一组', () => {
    const onB = completeSets(createSession(T0, plan), 4)
    expect(onB.activeExId).toBe('B')
    const s = undo(onB, T0 + 500_000)
    expect(s.activeExId).toBe('A')
    expect(completedSets(s, plan)).toBe(3)
    expect(s.phase).toBe('ready')
  })

  it('撤销「跳过动作」回到被跳过的动作', () => {
    const did2 = completeSets(createSession(T0, plan), 2)
    const skipped = skipExercise(did2, plan, T0 + 100_000)
    const s = undo(skipped, T0 + 100_001)
    expect(s.activeExId).toBe('A')
    expect(completedSets(s, plan)).toBe(2)
    expect(planProgress(s, plan)[0]!.skipped).toBe(false)
  })

  it('没有历史或已结束时忽略', () => {
    const fresh = createSession(T0, plan)
    expect(undo(fresh, T0)).toBe(fresh)
    const done = finish(fresh, T0)
    expect(undo(done, T0)).toBe(done)
  })
})

describe('summarize', () => {
  it('统计每个动作的完成数和跳过标记', () => {
    let s = completeSets(createSession(T0, plan), 2)
    s = skipExercise(s, plan, T0 + 100_000)
    s = advance(s, plan, T0 + 200_000)
    s = completeSets(s, 1)
    expect(summarize(s, plan)).toEqual([
      { name: 'A', sets: 4, done: 2, skipped: true },
      { name: 'B', sets: 5, done: 1, skipped: false },
    ])
  })
})
