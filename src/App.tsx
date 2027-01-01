import { useCallback, useEffect, useRef, useState } from 'react'
import { DoneScreen } from './components/DoneScreen'
import { PlanScreen } from './components/PlanScreen'
import { Toast, type ToastState } from './components/Toast'
import { WorkoutScreen } from './components/WorkoutScreen'
import { useAudioCue, vibrate } from './hooks/useAudioCue'
import { createSession } from './session'
import { loadState, saveState } from './storage'
import type { AppState } from './types'

export default function App() {
  const [state, setState] = useState<AppState>(loadState)
  const [toast, setToast] = useState<ToastState | null>(null)
  const { unlock, beep } = useAudioCue()

  // 任何状态变化都立即落盘，误关页面 / 刷新不丢进度
  useEffect(() => saveState(state), [state])

  const notify = useCallback((msg: string) => setToast({ id: Date.now(), msg }), [])

  // 恢复到训练中时提示一次
  const greetedRef = useRef(false)
  useEffect(() => {
    if (greetedRef.current) return
    greetedRef.current = true
    if (state.session) notify('已恢复上次训练进度')
  }, [notify, state.session])

  const session = state.session
  const screen = !session ? 'plan' : session.phase === 'done' ? 'done' : 'workout'

  const start = () => {
    if (!state.plan.length) {
      notify('请先添加动作')
      return
    }
    unlock()
    setState((s) => ({ ...s, session: createSession(Date.now()) }))
  }

  const cue = () => {
    beep()
    vibrate([200, 100, 200, 100, 400])
  }

  return (
    <div className="app" data-phase={session?.phase === 'rest' ? 'rest' : 'ready'}>
      {screen === 'plan' && (
        <PlanScreen
          plan={state.plan}
          templates={state.templates}
          onPlanChange={(plan) => setState((s) => ({ ...s, plan }))}
          onTemplatesChange={(templates) => setState((s) => ({ ...s, templates }))}
          onStart={start}
          notify={notify}
        />
      )}

      {screen === 'workout' && session && (
        <WorkoutScreen
          plan={state.plan}
          session={session}
          onSessionChange={(updater) => setState((s) => (s.session ? { ...s, session: updater(s.session) } : s))}
          onCue={cue}
        />
      )}

      {screen === 'done' && session && (
        <DoneScreen
          plan={state.plan}
          session={session}
          onAgain={start}
          onEdit={() => setState((s) => ({ ...s, session: null }))}
        />
      )}

      <Toast toast={toast} />
    </div>
  )
}
