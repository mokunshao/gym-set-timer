import { describe, expect, it } from 'vitest'
import { clampInt, fmtClock, fmtElapsed, normalizeExercise, parseLine, parsePlanText } from './parser'

describe('parseLine', () => {
  it('基础格式 名称+组数x个数', () => {
    expect(parseLine('杠铃深蹲4x8')).toMatchObject({ name: '杠铃深蹲', sets: 4, reps: 8, restSec: 90, note: '' })
  })

  it('支持 × 、* 和空格', () => {
    expect(parseLine('腿屈伸4×12')).toMatchObject({ name: '腿屈伸', sets: 4, reps: 12 })
    expect(parseLine('卧推 4 x 10')).toMatchObject({ name: '卧推', sets: 4, reps: 10 })
    expect(parseLine('卧推4*10')).toMatchObject({ name: '卧推', sets: 4, reps: 10 })
  })

  it('/秒数 指定休息时间', () => {
    expect(parseLine('哑铃直腿硬拉4x8/120')).toMatchObject({ name: '哑铃直腿硬拉', restSec: 120, note: '' })
  })

  it('rm 前缀去掉，剩余文字进备注', () => {
    expect(parseLine('腿举5x8rm（5秒离心）')).toMatchObject({ name: '腿举', sets: 5, reps: 8, note: '（5秒离心）' })
    expect(parseLine('深蹲5x5RM')).toMatchObject({ note: '' })
  })

  it('清理行首序号', () => {
    expect(parseLine('1. 卧推4x10')).toMatchObject({ name: '卧推' })
    expect(parseLine('2、腿举5x8')).toMatchObject({ name: '腿举' })
  })

  it('名称可省略', () => {
    expect(parseLine('4x8')).toMatchObject({ name: '', sets: 4, reps: 8 })
  })

  it('名称里带数字不会误判', () => {
    expect(parseLine('45度背屈伸3x12')).toMatchObject({ name: '45度背屈伸', sets: 3, reps: 12 })
    expect(parseLine('21响礼炮4x8')).toMatchObject({ name: '21响礼炮' })
  })

  it('序号和带数字的名称同时存在', () => {
    expect(parseLine('1. 45度背屈伸3x12')).toMatchObject({ name: '45度背屈伸', sets: 3, reps: 12 })
  })

  it('无法识别返回 null', () => {
    expect(parseLine('这是一行无法识别的文字')).toBeNull()
    expect(parseLine('')).toBeNull()
  })
})

describe('parsePlanText', () => {
  it('多行解析并统计跳过行数', () => {
    const r = parsePlanText('杠铃深蹲4x8\n\n腿举5x8rm（5秒离心）\n乱码一行\n器械腿弯举5x8')
    expect(r.exercises.map((e) => e.name)).toEqual(['杠铃深蹲', '腿举', '器械腿弯举'])
    expect(r.skipped).toBe(1)
  })
})

describe('normalizeExercise / clampInt', () => {
  it('组数和个数超出范围时截断', () => {
    expect(normalizeExercise({ sets: 999, reps: 0 })).toMatchObject({ sets: 50, reps: 1 })
    expect(normalizeExercise({ sets: 'abc', reps: 8 })).toBeNull()
  })

  it('clampInt 处理空值和小数', () => {
    expect(clampInt('', 1, 10, 7)).toBe(7)
    expect(clampInt('3.9', 1, 10, 7)).toBe(3)
    expect(clampInt(42, 1, 10, 7)).toBe(10)
  })
})

describe('格式化', () => {
  it('fmtClock 向上取整', () => {
    expect(fmtClock(90_000)).toBe('1:30')
    expect(fmtClock(89_001)).toBe('1:30')
    expect(fmtClock(89_000)).toBe('1:29')
    expect(fmtClock(1)).toBe('0:01')
    expect(fmtClock(-5)).toBe('0:00')
  })

  it('fmtElapsed', () => {
    expect(fmtElapsed(0)).toBe('0:00')
    expect(fmtElapsed(61_000)).toBe('1:01')
    expect(fmtElapsed(3_661_000)).toBe('1:01:01')
  })
})
