import { useRef, type ReactNode } from 'react'

import { useI18n } from '../../lib/i18n'
import { dragFloat, LIMITS, MODES, type Effective, type Grip, type PanelKey, type PanelLayout, type PanelMode } from '../../lib/workspace'

const ICON: Record<PanelMode, ReactNode> = {
  push: <path d="M1.5 2.5h13v11h-13zM6 2.5v11" />,
  overlay: <><path d="M1.5 2.5h13v11h-13z" /><path d="M1.5 2.5h6v11h-6z" fill="currentColor" fillOpacity=".45" /></>,
  float: <><path d="M1.5 2.5h13v11h-13z" /><path d="M6 5.5h6v5H6z" fill="currentColor" fillOpacity=".45" /></>,
}
const LABEL = { push: 'panelPush', overlay: 'panelOverlay', float: 'panelFloat' } as const
const GRIPS: [string, Grip][] = [['w', [-1, 0]], ['e', [1, 0]], ['n', [0, -1]], ['s', [0, 1]], ['tl', [-1, -1]], ['tr', [1, -1]], ['bl', [-1, 1]], ['br', [1, 1]]]

/**
 * Side panel of the study page. It sits beside the viewer in the page grid and is hidden, not unmounted, when closed:
 * opening and closing never touches the viewer, and half-typed notes stay. Children bring their own .panel-body (the part that
 * scrolls) and may keep a summary or a footer fixed around it.
 * A floating panel is placed by CSS alone (see .panel.float): it stays inside the picture area whatever is saved, and the saved
 * place survives a smaller window.
 */
export default function Panel({ side, title, state, chosen, front, onFront, onMode, onDrag, onClose, children }: {
  side: PanelKey
  title: string
  state: Effective[PanelKey]
  /** The doctor's own choice; differs from state.mode while the window is too narrow for push. */
  chosen: PanelMode
  front: boolean
  onFront: () => void
  onMode: (mode: PanelMode) => void
  /** Width, place or height while dragging; done = released (or an arrow key), time to save it. */
  onDrag: (patch: Partial<PanelLayout>, done: boolean) => void
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useI18n()
  const root = useRef<HTMLElement>(null), from = useRef<{ x: number; y: number; box: Parameters<typeof dragFloat>[1] } | null>(null)
  const float = state.mode === 'float'
  /** The panel as drawn and the area it is in. For a positioned box the browser reports left, right… as the real distances. */
  const onScreen = () => {
    const c = getComputedStyle(root.current!), [x, y, w, h, right, bottom] = [c.left, c.top, c.width, c.height, c.right, c.bottom].map(parseFloat)
    return { x, y, w, h, W: x + w + right, H: y + h + bottom }
  }
  /** Drag a floating panel by its title bar or by an edge. The pointer is captured: the viewer underneath gets nothing. */
  const grab = (grip: Grip) => {
    const to = (e: React.PointerEvent) => from.current ? dragFloat(side, from.current.box, grip, e.clientX - from.current.x, e.clientY - from.current.y) : {}
    return {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.button || (e.target as Element).closest('button')) return
        from.current = { x: e.clientX, y: e.clientY, box: onScreen() }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove: (e: React.PointerEvent) => { if (from.current) onDrag(to(e), false) },
      onPointerUp: (e: React.PointerEvent) => { if (from.current) onDrag(to(e), true); from.current = null },
      onLostPointerCapture: () => { if (from.current) onDrag({}, true); from.current = null },  // cancelled: back to where it was
    }
  }
  const drag = (e: React.PointerEvent<HTMLElement>, done: boolean) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const box = e.currentTarget.parentElement!.getBoundingClientRect()
    onDrag({ w: side === 'l' ? e.clientX - box.left : box.right - e.clientX }, done)
  }
  return (
    <section ref={root} className={`panel ${side} ${state.mode} ${front ? 'front' : ''}`} hidden={!state.open} aria-label={title} onPointerDown={onFront} onFocus={onFront}
      style={float ? { width: state.w, height: state.h, left: `clamp(0px, ${state.x}px, 100% - ${state.w}px)`, top: `clamp(0px, ${state.y}px, 100% - ${state.h}px)` } : { width: state.w }}>
      <div className="panel-head" {...(float && grab([0, 0]))}>
        <h2 {...(float && { tabIndex: 0, title: t('panelMoveTip'), 'aria-description': t('panelMoveTip'), onKeyDown: (e: React.KeyboardEvent) => {
          const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]
          if (step) { e.preventDefault(); onDrag(dragFloat(side, onScreen(), e.shiftKey ? [step[0] ? 1 : 0, step[1] ? 1 : 0] : [0, 0], step[0], step[1]), true) }
        } })}>{title}</h2>
        <div className="seg">
          {MODES.map((m) => (
            <button key={m} type="button" aria-pressed={chosen === m} title={t(LABEL[m])} aria-label={t(LABEL[m])} onClick={() => onMode(m)}>
              <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">{ICON[m]}</svg>
            </button>
          ))}
        </div>
        <button type="button" className="btn-small icon-btn" onClick={onClose} title={t('panelClose')} aria-label={t('panelClose')}>✕</button>
      </div>
      {state.fallback && <p className="panel-fallback" role="status">{t('panelFallback')}</p>}
      {children}
      {float ? GRIPS.map(([name, grip]) => <div key={name} className={`panel-grip ${name}`} title={t('panelGripTip')} {...grab(grip)} />)
        : <div className="panel-edge" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('panelResize', { name: title })} title={t('panelResizeTip')}
        aria-valuenow={state.w} aria-valuemin={LIMITS[side][0]} aria-valuemax={LIMITS[side][1]}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={(e) => drag(e, false)} onPointerUp={(e) => drag(e, true)} onPointerCancel={(e) => drag(e, true)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
          if (step) { e.preventDefault(); onDrag({ w: state.w + (side === 'l' ? step : -step) }, true) }
        }} />}
    </section>
  )
}
