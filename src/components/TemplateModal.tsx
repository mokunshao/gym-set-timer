import { useState } from 'react'
import type { Exercise, Template } from '../types'

interface TemplateModalProps {
  templates: Template[]
  plan: Exercise[]
  onClose: () => void
  onSave: (name: string) => void
  onLoad: (tpl: Template) => void
  onDelete: (tpl: Template) => void
  notify: (msg: string) => void
}

export function TemplateModal({ templates, plan, onClose, onSave, onLoad, onDelete, notify }: TemplateModalProps) {
  const [name, setName] = useState('')

  const save = () => {
    if (!plan.length) {
      notify('当前计划是空的')
      return
    }
    onSave(name.trim() || `训练 ${templates.length + 1}`)
    setName('')
  }

  return (
    <div
      className="modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-sheet">
        <h3>训练模板</h3>
        <div className="row-left">
          <input
            className="text-input"
            type="text"
            placeholder="模板名称，如：第三天 臀腿"
            maxLength={30}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
            }}
          />
          <button className="secondary sm" onClick={save} disabled={!plan.length}>保存当前计划</button>
        </div>

        <div className="tpl-list">
          {templates.map((t) => (
            <div key={t.id} className="tpl-row" data-id={t.id}>
              <div className="tpl-info">
                <div className="tpl-name">{t.name}</div>
                <div className="tpl-meta">{t.plan.length} 个动作</div>
              </div>
              <button className="secondary sm" onClick={() => onLoad(t)}>载入</button>
              <button
                className="icon danger"
                aria-label="删除"
                onClick={() => {
                  if (confirm(`删除模板「${t.name}」？`)) {
                    onDelete(t)
                    notify(`已删除模板「${t.name}」`)
                  }
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        {templates.length === 0 && (
          <div className="empty">还没有模板。给当前计划起个名字保存，下次一键载入。</div>
        )}

        <button className="secondary" onClick={onClose}>关闭</button>
      </div>
    </div>
  )
}
