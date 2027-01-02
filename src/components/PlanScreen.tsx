import { useEffect, useRef, useState } from 'react'
import { createExercise, EXERCISE_NAMES, parsePlanText } from '../parser'
import type { PlanProgress } from '../session'
import type { Exercise, Template } from '../types'
import { DEFAULT_REST, LIMITS } from '../types'
import { NumberField } from './NumberField'
import { TemplateModal } from './TemplateModal'

interface PlanScreenProps {
  plan: Exercise[]
  templates: Template[]
  onPlanChange: (plan: Exercise[]) => void
  onTemplatesChange: (templates: Template[]) => void
  onStart: () => void
  notify: (msg: string) => void
  /** 训练中回到计划页时传入；不传则底部显示「开始训练」 */
  onBack?: () => void
  backLabel?: string
  /** 训练中每个动作的进度，用于显示 2/4 */
  progress?: PlanProgress[] | null
}

export function PlanScreen({
  plan, templates, onPlanChange, onTemplatesChange, onStart, notify, onBack, backLabel, progress,
}: PlanScreenProps) {
  const [showTemplates, setShowTemplates] = useState(false)
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkText, setBulkText] = useState('')

  const update = (id: string, patch: Partial<Exercise>) =>
    onPlanChange(plan.map((e) => (e.id === id ? { ...e, ...patch } : e)))

  const move = (index: number, dir: -1 | 1) => {
    const to = index + dir
    if (to < 0 || to >= plan.length) return
    const next = [...plan]
    ;[next[index], next[to]] = [next[to]!, next[index]!]
    onPlanChange(next)
  }

  const remove = (id: string) => onPlanChange(plan.filter((e) => e.id !== id))

  const add = () => {
    const last = plan[plan.length - 1]
    const ex = createExercise({ restSec: last ? last.restSec : DEFAULT_REST })
    onPlanChange([...plan, ex])
    setJustAddedId(ex.id)
  }

  const closeBulk = () => {
    setBulkOpen(false)
    setBulkText('')
  }

  const applyBulk = () => {
    const { exercises, skipped } = parsePlanText(bulkText)
    if (!exercises.length) {
      notify('没有识别到动作，请检查格式')
      return
    }
    onPlanChange(exercises)
    setJustAddedId(null)
    closeBulk()
    notify(`已导入 ${exercises.length} 个动作${skipped ? `，跳过 ${skipped} 行` : ''}`)
  }

  return (
    <section className="screen">
      <header className="topbar">
        <h1>{onBack ? '训练计划' : '今日计划'}</h1>
        <button className="ghost" onClick={() => setShowTemplates(true)}>模板</button>
      </header>

      <main className="plan-main">
        <ol className="exercise-list">
          {plan.map((ex, i) => (
            <ExerciseItem
              key={ex.id}
              ex={ex}
              index={i}
              total={plan.length}
              autoFocus={ex.id === justAddedId}
              progress={progress?.find((p) => p.ex.id === ex.id) ?? null}
              onChange={(patch) => update(ex.id, patch)}
              onMove={(dir) => move(i, dir)}
              onDelete={() => remove(ex.id)}
            />
          ))}
        </ol>

        <div className="plan-actions">
          <button className="secondary" onClick={add}>＋ 添加动作</button>
          <button className="secondary" onClick={() => (bulkOpen ? closeBulk() : setBulkOpen(true))}>
            {bulkOpen ? '收起导入' : '批量导入'}
          </button>
        </div>

        {bulkOpen && (
          <div className="panel">
            <BulkTextarea value={bulkText} onChange={setBulkText} />
            <div className="hint">支持「4x8」「4×8」「4x8/120」（斜杠后为休息秒数，不写默认 90 秒）。识别不了的行会跳过。</div>
            <div className="panel-actions">
              <button className="ghost" onClick={closeBulk}>取消</button>
              <button className="primary sm" onClick={applyBulk} disabled={!bulkText.trim()}>解析并替换</button>
            </div>
          </div>
        )}
      </main>

      <footer className="bottombar">
        {onBack ? (
          <>
            <button className="primary" onClick={onBack}>{backLabel ?? '返回训练'}</button>
            <div className="hint center-hint">改动立即生效，点上面按钮回到训练</div>
          </>
        ) : (
          <button className="primary" onClick={onStart} disabled={plan.length === 0}>
            {plan.length ? `开始训练 · ${plan.length} 个动作` : '开始训练'}
          </button>
        )}
      </footer>

      <datalist id="exercise-names">
        {EXERCISE_NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {showTemplates && (
        <TemplateModal
          templates={templates}
          plan={plan}
          onClose={() => setShowTemplates(false)}
          onSave={(name) => {
            const existing = templates.find((t) => t.name === name)
            const tpl: Template = { id: existing?.id ?? createExercise().id, name, plan }
            onTemplatesChange(existing ? templates.map((t) => (t.id === existing.id ? tpl : t)) : [tpl, ...templates])
            notify(existing ? `已更新模板「${name}」` : `已保存模板「${name}」`)
          }}
          onLoad={(tpl) => {
            // 复制一份并换新 id，避免模板和当前计划共享同一批对象
            onPlanChange(tpl.plan.map((e) => ({ ...e, id: createExercise().id })))
            setJustAddedId(null)
            setShowTemplates(false)
            notify(`已载入「${tpl.name}」`)
          }}
          onDelete={(tpl) => onTemplatesChange(templates.filter((t) => t.id !== tpl.id))}
          notify={notify}
        />
      )}
    </section>
  )
}

// ---------- 单个动作 ----------

interface ExerciseItemProps {
  ex: Exercise
  index: number
  total: number
  autoFocus: boolean
  progress: PlanProgress | null
  onChange: (patch: Partial<Exercise>) => void
  onMove: (dir: -1 | 1) => void
  onDelete: () => void
}

function ExerciseItem({ ex, index, total, autoFocus, progress, onChange, onMove, onDelete }: ExerciseItemProps) {
  const nameRef = useRef<HTMLInputElement>(null)

  // 新添加的动作：滚动到可见并聚焦名称输入框
  useEffect(() => {
    if (!autoFocus) return
    nameRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 250)
    return () => clearTimeout(t)
  }, [autoFocus])

  return (
    <li className="ex-item">
      <div className="ex-row">
        <span className="ex-idx">{index + 1}</span>
        <input
          ref={nameRef}
          className="ex-name"
          type="text"
          placeholder="动作名称（可选）"
          list="exercise-names"
          autoComplete="off"
          value={ex.name}
          onChange={(e) => onChange({ name: e.target.value })}
          onBlur={() => onChange({ name: ex.name.trim() })}
        />
        <div className="ex-ops">
          {progress && (
            <span className={`ex-progress${progress.complete ? ' ok' : ''}`}>
              {progress.done}/{ex.sets}
            </span>
          )}
          <button className="icon" onClick={() => onMove(-1)} disabled={index === 0} aria-label="上移">↑</button>
          <button className="icon" onClick={() => onMove(1)} disabled={index === total - 1} aria-label="下移">↓</button>
          <button className="icon danger" onClick={onDelete} aria-label="删除">✕</button>
        </div>
      </div>
      <div className="ex-row nums">
        <label>
          组数
          <NumberField ariaLabel="组数" value={ex.sets} min={LIMITS.sets[0]} max={LIMITS.sets[1]} fallback={1} onCommit={(v) => onChange({ sets: v })} />
        </label>
        <label>
          每组
          <NumberField ariaLabel="每组个数" value={ex.reps} min={LIMITS.reps[0]} max={LIMITS.reps[1]} fallback={1} onCommit={(v) => onChange({ reps: v })} />
          个
        </label>
        <label>
          休息
          <NumberField ariaLabel="休息秒数" value={ex.restSec} min={LIMITS.restSec[0]} max={LIMITS.restSec[1]} fallback={DEFAULT_REST} step={5} onCommit={(v) => onChange({ restSec: v })} />
          秒
        </label>
      </div>
      <input
        className="ex-note"
        type="text"
        placeholder="备注（可选，如：5秒离心）"
        value={ex.note}
        onChange={(e) => onChange({ note: e.target.value })}
        onBlur={() => onChange({ note: ex.note.trim() })}
      />
    </li>
  )
}

// ---------- 批量导入 ----------

function BulkTextarea({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)

  // 打开面板时自动聚焦，并滚动到可见
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), 250)
    return () => clearTimeout(t)
  }, [])

  return (
    <textarea
      ref={ref}
      className="text-input"
      placeholder={'每行一个动作，格式：名称+组数x个数\n\n杠铃深蹲4x8\n腿举5x8（5秒离心）\n卧推4x8/120'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
