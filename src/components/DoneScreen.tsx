import { fmtElapsed } from '../parser'
import { completedSets, summarize } from '../session'
import type { Exercise, Session } from '../types'

interface DoneScreenProps {
  plan: Exercise[]
  session: Session
  onAgain: () => void
  onEdit: () => void
  /** 计划里再加动作，接着这次训练继续 */
  onAddMore: () => void
}

export function DoneScreen({ plan, session, onAgain, onEdit, onAddMore }: DoneScreenProps) {
  const end = session.finishedAt ?? Date.now()
  const rows = summarize(session, plan)

  return (
    <section className="screen">
      <main className="done-main">
        <div className="done-emoji">🎉</div>
        <h2>训练完成</h2>
        <div className="done-stats">
          总用时 {fmtElapsed(end - session.startedAt)} · 完成 {completedSets(session, plan)} 组
        </div>
        <div className="done-list">
          {rows.map((r, i) => {
            const complete = r.done >= r.sets
            const partialSkip = !complete && r.skipped
            return (
              <div key={i} className="li">
                <span>{r.name}</span>
                <span className={complete ? 'ok' : 'skip'}>
                  {r.done}/{r.sets}
                  {partialSkip ? ' · 跳过' : ''}
                </span>
              </div>
            )
          })}
        </div>
      </main>
      <footer className="bottombar">
        <button className="primary" onClick={onAgain}>再来一次</button>
        <div className="row">
          <button className="secondary" onClick={onAddMore}>＋ 加动作继续</button>
          <button className="secondary" onClick={onEdit}>修改计划</button>
        </div>
      </footer>
    </section>
  )
}
