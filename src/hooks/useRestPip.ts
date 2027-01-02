import { useCallback, useEffect, useRef, useState } from 'react'

/** 小窗里要显示的内容，每次重绘前向调用方要一次最新值 */
export interface PipSnapshot {
  /** 顶部小字：组间休息 / 动作名 */
  label: string
  /** 主显示：倒计时 mm:ss，或者「第 3 组」 */
  main: string
  /** 底部一行：下一组 / 下一个动作 */
  sub: string
  /** 休息进度 0~1，非休息时传 0 */
  ratio: number
  /** 最后 5 秒用醒目颜色 */
  urgent: boolean
}

/** 画中画能力：document = 桌面 Chrome 的文档画中画；video = 视频画中画（iOS Safari 走这条） */
export type PipSupport = 'document' | 'video' | 'none'

interface DocumentPipApi {
  window: Window | null
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>
}

function documentPipApi(): DocumentPipApi | null {
  const api = (window as unknown as { documentPictureInPicture?: DocumentPipApi })
    .documentPictureInPicture
  return api && typeof api.requestWindow === 'function' ? api : null
}

type VideoPipElement = HTMLVideoElement & {
  webkitSetPresentationMode?: (mode: 'picture-in-picture' | 'inline') => void
}

function videoPipSupported(): boolean {
  if (typeof document === 'undefined') return false
  const v = document.createElement('video') as VideoPipElement
  return typeof v.requestPictureInPicture === 'function' ||
    typeof v.webkitSetPresentationMode === 'function'
}

function detectSupport(): PipSupport {
  if (typeof window === 'undefined') return 'none'
  if (documentPipApi()) return 'document'
  if (videoPipSupported()) return 'video'
  return 'none'
}

/**
 * 休息倒计时画中画：把倒计时放进一个常驻小窗，切到别的 app 也能看见。
 * - 桌面 Chrome / Edge：Document Picture-in-Picture，直接用 DOM 渲染
 * - iOS Safari / 其他：canvas + captureStream 塞进 video 走视频画中画，
 *   并挂一条静音音轨——iOS 只对有声音的媒体开放画中画，顺带让页面不被冻结
 */
export function useRestPip(getSnapshot: () => PipSnapshot) {
  const snapRef = useRef(getSnapshot)
  snapRef.current = getSnapshot

  const [support] = useState<PipSupport>(detectSupport)
  const [active, setActive] = useState(false)
  const teardownRef = useRef<(() => void) | null>(null)

  const stop = useCallback(() => {
    const fn = teardownRef.current
    teardownRef.current = null
    fn?.()
  }, [])

  const onWindowClosed = useCallback(() => {
    teardownRef.current = null
    setActive(false)
  }, [])

  const open = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (teardownRef.current) return { ok: true }
    const get = () => snapRef.current()

    const api = documentPipApi()
    if (api) {
      try {
        const win = await api.requestWindow({ width: 320, height: 240 })
        teardownRef.current = mountDocumentPip(win, get, onWindowClosed)
        setActive(true)
        return { ok: true }
      } catch {
        // 继续尝试视频画中画
      }
    }

    if (videoPipSupported()) {
      try {
        teardownRef.current = await mountVideoPip(get, onWindowClosed)
        setActive(true)
        return { ok: true }
      } catch {
        return { ok: false, reason: '浏览器没有允许画中画' }
      }
    }

    return { ok: false, reason: '当前浏览器不支持画中画' }
  }, [onWindowClosed])

  const toggle = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (teardownRef.current) {
      teardownRef.current()
      teardownRef.current = null
      setActive(false)
      return { ok: true }
    }
    return open()
  }, [open])

  useEffect(() => () => stop(), [stop])

  return { support, active, open, toggle }
}

// ---------- 文档画中画（桌面 Chrome / Edge） ----------

const DOC_CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden}
body{
  background:#0d1117;color:#f3f5f9;user-select:none;
  font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2.5vmin;padding:4vmin 3vmin}
.label{font-size:max(10px,3.6vmin);letter-spacing:.16em;color:#7d8798}
.main{font-size:min(34vmin,25vw);line-height:.95;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.sub{max-width:100%;font-size:max(11px,4vmin);color:#aab4c4;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{width:84%;height:max(4px,1.4vmin);border-radius:999px;background:#232b38;overflow:hidden}
.fill{height:100%;width:0;border-radius:999px;background:#4ade80;transition:width .2s linear}
.urgent{color:#ff6b6b}
.fill.urgent{background:#ff6b6b}
`

function mountDocumentPip(
  win: Window,
  get: () => PipSnapshot,
  onClosed: () => void,
): () => void {
  const doc = win.document
  doc.head.innerHTML = `<meta charset="utf-8"><title>休息</title><style>${DOC_CSS}</style>`
  doc.body.innerHTML = `
    <div class="wrap">
      <div class="label"></div>
      <div class="main"></div>
      <div class="bar"><div class="fill"></div></div>
      <div class="sub"></div>
    </div>`
  const label = doc.querySelector('.label') as HTMLElement
  const main = doc.querySelector('.main') as HTMLElement
  const sub = doc.querySelector('.sub') as HTMLElement
  const fill = doc.querySelector('.fill') as HTMLElement

  const render = () => {
    const s = get()
    label.textContent = s.label
    main.textContent = s.main
    main.classList.toggle('urgent', s.urgent)
    sub.textContent = s.sub
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, s.ratio)) * 100)}%`
    fill.classList.toggle('urgent', s.urgent)
  }
  render()

  const timer = setInterval(render, 250)
  let closed = false
  win.addEventListener('pagehide', () => {
    if (closed) return
    closed = true
    clearInterval(timer)
    onClosed()
  })

  return () => {
    clearInterval(timer)
    if (!closed) {
      closed = true
      try {
        win.close()
      } catch {
        // 窗口已经被用户关掉
      }
    }
  }
}

// ---------- 视频画中画（iOS Safari / 其他） ----------

const PIP_W = 640
const PIP_H = 360
const FONT_STACK = '-apple-system, "PingFang SC", system-ui, sans-serif'

/** 静音音轨：iOS 用它判定「有声音的媒体」，才允许进画中画，同时让页面保持活跃 */
function createSilentAudio(): { stream: MediaStream; close: () => void } | null {
  try {
    const ac = new AudioContext()
    if (ac.state === 'suspended') void ac.resume()
    const dest = ac.createMediaStreamDestination()
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    gain.gain.value = 0
    osc.connect(gain)
    gain.connect(dest)
    osc.start()
    return {
      stream: dest.stream,
      close: () => {
        try {
          osc.stop()
          void ac.close()
        } catch {
          // ignore
        }
      },
    }
  } catch {
    return null
  }
}

async function mountVideoPip(
  get: () => PipSnapshot,
  onClosed: () => void,
): Promise<() => void> {
  const canvas = document.createElement('canvas')
  canvas.width = PIP_W
  canvas.height = PIP_H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no-2d')
  const context = ctx

  const stream = canvas.captureStream(10)
  const audio = createSilentAudio()
  const track = audio?.stream.getAudioTracks()[0]
  if (track) stream.addTrack(track)

  const video = document.createElement('video') as VideoPipElement
  video.playsInline = true
  // 有静音音轨时不要 mute，被 mute 的 video 在 iOS 上进不了画中画
  video.muted = false
  video.volume = 1
  video.srcObject = stream
  video.style.cssText =
    'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:-1'
  document.body.appendChild(video)

  const render = () => drawPip(context, get())
  render()
  const timer = setInterval(render, 250)

  let closed = false
  const teardown = () => {
    if (closed) return
    closed = true
    clearInterval(timer)
    try {
      video.pause()
    } catch {
      // ignore
    }
    video.srcObject = null
    video.remove()
    audio?.close()
    onClosed()
  }

  try {
    await video.play()
    if (typeof video.requestPictureInPicture === 'function') {
      await video.requestPictureInPicture()
    } else if (video.webkitSetPresentationMode) {
      video.webkitSetPresentationMode('picture-in-picture')
    } else {
      throw new Error('no-pip')
    }
  } catch (e) {
    teardown()
    throw e
  }

  video.addEventListener('leavepictureinpicture', teardown)
  return teardown
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  weight: string,
): void {
  let s = size
  ctx.font = `${weight} ${s}px ${FONT_STACK}`
  while (s > 12 && ctx.measureText(text).width > maxWidth) {
    s -= 2
    ctx.font = `${weight} ${s}px ${FONT_STACK}`
  }
  ctx.fillText(text, x, y)
}

function bar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r)
  else ctx.rect(x, y, w, h)
  ctx.fill()
}

function drawPip(ctx: CanvasRenderingContext2D, s: PipSnapshot): void {
  ctx.fillStyle = '#0d1117'
  ctx.fillRect(0, 0, PIP_W, PIP_H)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.fillStyle = '#7d8798'
  ctx.font = `600 22px ${FONT_STACK}`
  ctx.fillText(s.label, PIP_W / 2, 62)

  ctx.fillStyle = s.urgent ? '#ff6b6b' : '#f3f5f9'
  fitText(ctx, s.main, PIP_W / 2, 172, PIP_W - 80, 118, '800')

  const barW = 460
  const barX = (PIP_W - barW) / 2
  ctx.fillStyle = '#232b38'
  bar(ctx, barX, 266, barW, 10, 5)
  ctx.fillStyle = s.urgent ? '#ff6b6b' : '#4ade80'
  const filled = Math.max(0, Math.min(1, s.ratio)) * barW
  if (filled > 0.5) bar(ctx, barX, 266, filled, 10, 5)

  ctx.fillStyle = '#aab4c4'
  fitText(ctx, s.sub, PIP_W / 2, 314, PIP_W - 60, 26, '600')
}
