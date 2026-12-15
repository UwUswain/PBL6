import type { ReactNode } from 'react'

import { useI18n } from '../../lib/i18n'
import { LIMITS, type Effective, type PanelKey, type PanelMode } from '../../lib/workspace'

const ICON: Record<PanelMode, ReactNode> = {
  push: <path d="M1.5 2.5h13v11h-13zM6 2.5v11" />,
  overlay: <><path d="M1.5 2.5h13v11h-13z" /><path d="M1.5 2.5h6v11h-6z" fill="currentColor" fillOpacity=".45" /></>,
}

/**
 * Side panel of the study page. It sits beside the viewer in the page grid and is hidden, not unmounted, when closed:
 * opening and closing never touches the viewer, and half-typed notes stay. Children bring their own .panel-body (the part that
 * scrolls) and may keep a summary or a footer fixed around it.
 */
export default function Panel({ side, title, state, chosen, front, onFront, onMode, onResize, onClose, children }: {
  side: PanelKey
  title: string
  state: Effective[PanelKey]
  /** The doctor's own choice; differs from state.mode while the window is too narrow for push. */
  chosen: PanelMode
  front: boolean
  onFront: () => void
  onMode: (mode: PanelMode) => void
  /** Width while dragging the edge; done = released (or an arrow key), time to save it. */
  onResize: (w: number, done: boolean) => void
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useI18n()
  const drag = (e: React.PointerEvent<HTMLElement>, done: boolean) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const box = e.currentTarget.parentElement!.getBoundingClientRect()
    onResize(side === 'l' ? e.clientX - box.left : box.right - e.clientX, done)
  }
  return (
    <section className={`panel ${side} ${state.mode} ${front ? 'front' : ''}`} style={{ width: state.w }} hidden={!state.open} aria-label={title} onPointerDown={onFront}>
      <div className="panel-head">
        <h2>{title}</h2>
        <div className="seg">
          {(['push', 'overlay'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={chosen === m} title={t(m === 'push' ? 'panelPush' : 'panelOverlay')} aria-label={t(m === 'push' ? 'panelPush' : 'panelOverlay')} onClick={() => onMode(m)}>
              <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">{ICON[m]}</svg>
            </button>
          ))}
        </div>
        <button type="button" className="btn-small icon-btn" onClick={onClose} title={t('panelClose')} aria-label={t('panelClose')}>✕</button>
      </div>
      {state.fallback && <p className="panel-fallback" role="status">{t('panelFallback')}</p>}
      {children}
      <div className="panel-edge" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('panelResize', { name: title })} title={t('panelResizeTip')}
        aria-valuenow={state.w} aria-valuemin={LIMITS[side][0]} aria-valuemax={LIMITS[side][1]}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={(e) => drag(e, false)} onPointerUp={(e) => drag(e, true)} onPointerCancel={(e) => drag(e, true)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
          if (step) { e.preventDefault(); onResize(state.w + (side === 'l' ? step : -step), true) }
        }} />
    </section>
  )
}
