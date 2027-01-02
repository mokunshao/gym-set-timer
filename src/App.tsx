import { useCallback, useEffect, useRef, useState } from 'react'
import { DoneScreen } from './components/DoneScreen'
import { PlanScreen } from './components/PlanScreen'
import { Toast, type ToastState } from './components/Toast'
import { WorkoutScreen } from './components/WorkoutScreen'
import { useAudioCue, vibrate } from './hooks/useAudioCue'
import { useRestNotification } from './hooks/useRestNotification'
import { useRestPush } from './hooks/useRestPush'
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
  // 服务端定时推送：页面被挂起也能提醒（需要配置 VITE_PUSH_API）
  const restPush = useRestPush(state.session, state.plan)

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

  /** 通知自检 / 开权限：权限已有时发一条测试通知并顺手开启后台推送 */
  const enableNotify = () => {
    if (!notifySupported) {
      notify('当前浏览器不支持通知；iOS 需要先「添加到主屏幕」再打开')
      return
    }
    const granted = () => {
      void restPush.enable().then((pushOk) =>
        notify(
          pushOk
            ? '已开启后台推送，切到别的 app 也会提醒'
            : restPush.configured
              ? '后台推送订阅失败，先用本地通知（页面活着时才提醒）'
              : '已开启本地通知（未配置推送服务，切走后可能收不到）',
        ),
      )
    }
    if (notifyPermission === 'granted') {
      void notifyRestEnd('测试通知', '休息结束时就会这样提醒你')
      granted()
      return
    }
    void requestNotify().then((p) => {
      if (p === 'granted') granted()
      else if (p === 'denied') notify('通知被浏览器拒绝，需要在站点设置里手动允许')
      else notify('没有拿到通知权限')
    })
  }

  // 已经给过通知权限就自动订阅后台推送（不用再点按钮）
  const pushInitRef = useRef(false)
  useEffect(() => {
    if (pushInitRef.current) return
    if (!notifySupported || notifyPermission !== 'granted' || !restPush.configured) return
    pushInitRef.current = true
    void restPush.enable()
  }, [notifySupported, notifyPermission, restPush.configured, restPush.enable])

  const start = () => {
    if (!state.plan.length) {
      notify('请先添加动作')
      return
    }
    unlock()
    // 开始训练是用户手势，顺手要一次通知权限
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
          onNotify={enableNotify}
          notifyReady={notifySupported && notifyPermission === 'granted'}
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
