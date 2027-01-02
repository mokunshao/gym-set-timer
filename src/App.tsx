import { useCallback, useEffect, useRef, useState } from 'react'
import { DoneScreen } from './components/DoneScreen'
import { PlanScreen } from './components/PlanScreen'
import { Toast, type ToastState } from './components/Toast'
import { WorkoutScreen } from './components/WorkoutScreen'
import { useAudioCue, vibrate } from './hooks/useAudioCue'
import { useRestNotification } from './hooks/useRestNotification'
import { createSession, planProgress, resume, syncPlan } from './session'
import { loadState, saveState } from './storage'
import type { AppState, Exercise } from './types'

export default function App() {
  const [state, setState] = useState<AppState>(loadState)
  const [toast, setToast] = useState<ToastState | null>(null)
  // 训练中也可以回到计划页加动作，改完再回来接着练
  const [editingPlan, setEditingPlan] = useState(false)
  const { unlock, beep } = useAudioCue()
  const {
    supported: notifySupported, permission: notifyPermission, request: requestNotify, notify: notifyRestEnd,
  } = useRestNotification()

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
  const screen = !session || editingPlan ? 'plan' : session.phase === 'done' ? 'done' : 'workout'
  const progress = session && screen === 'plan' ? planProgress(session, state.plan) : null
  const remaining = session ? planProgress(session, state.plan).filter((p) => !p.complete).length : 0
  const backLabel =
    session?.phase === 'done' ? (remaining ? '继续训练' : '查看训练总结') : '返回训练'

  const start = () => {
    if (!state.plan.length) {
      notify('请先添加动作')
      return
    }
    unlock()
    // 开始训练是用户手势，顺手要一次通知权限：休息结束时人不在页面上也能收到提醒
    if (notifySupported && notifyPermission === 'default') {
      void requestNotify().then((p) => {
        if (p === 'granted') notify('休息结束时会推送通知提醒')
      })
    }
    setEditingPlan(false)
    setState((s) => ({ ...s, session: createSession(Date.now(), s.plan) }))
  }

  // 训练中改计划：进度按动作 id 关联，增删动作不会错位，只校正一下当前动作
  const changePlan = (plan: Exercise[]) =>
    setState((s) => ({
      ...s,
      plan,
      session: s.session ? syncPlan(s.session, plan, Date.now()) : null,
    }))

  const backToTraining = () => {
    setEditingPlan(false)
    setState((s) =>
      s.session?.phase === 'done' ? { ...s, session: resume(s.session, s.plan, Date.now()) } : s,
    )
  }

  const cue = (message: string) => {
    beep()
    vibrate([200, 100, 200, 100, 400])
    // 用户没在看页面时再弹系统通知，正看着就只响铃
    void notifyRestEnd('休息结束', message)
  }

  return (
    <div className="app" data-phase={session?.phase === 'rest' ? 'rest' : 'ready'}>
      {screen === 'plan' && (
        <PlanScreen
          plan={state.plan}
          templates={state.templates}
          progress={progress}
          onPlanChange={changePlan}
          onTemplatesChange={(templates) => setState((s) => ({ ...s, templates }))}
          onStart={start}
          onBack={session ? backToTraining : undefined}
          backLabel={backLabel}
          notify={notify}
        />
      )}

      {screen === 'workout' && session && (
        <WorkoutScreen
          plan={state.plan}
          session={session}
          onSessionChange={(updater) => setState((s) => (s.session ? { ...s, session: updater(s.session) } : s))}
          onCue={cue}
          onOpenPlan={() => setEditingPlan(true)}
        />
      )}

      {screen === 'done' && session && (
        <DoneScreen
          plan={state.plan}
          session={session}
          onAgain={start}
          onEdit={() => setState((s) => ({ ...s, session: null }))}
          onAddMore={() => setEditingPlan(true)}
        />
      )}

      <Toast toast={toast} />
    </div>
  )
}
