import { useI18n, type Key } from '../../lib/i18n'
import { choose, modified, same, type PresetName, type Workspace } from '../../lib/workspace'

const NAMES: Record<PresetName, string> = { reading: 'Reading', focus: 'Focus', processing: 'Processing', custom: 'Custom' }

/** Presets for the panels around the viewer. Only a click here writes or deletes Custom. */
export default function WorkspaceMenu({ ws, onChange }: { ws: Workspace; onChange: (ws: Workspace) => void }) {
  const { t } = useI18n()
  const close = { type: 'button', popoverTarget: 'ws-menu', popoverTargetAction: 'hide' } as const
  const changed = modified(ws)
  return (
    <>
      <button type="button" className="btn-small" popoverTarget="ws-menu" title={changed ? t('wsModified', { name: NAMES[ws.preset] }) : t('wsTip')}>Workspace: <b>{NAMES[ws.preset]}{changed && ' •'}</b> ▾</button>
      <div id="ws-menu" className="ws-menu" popover="auto">
        {(Object.keys(NAMES) as PresetName[]).map((p) => (
          <button key={p} {...close} aria-pressed={ws.preset === p} disabled={p === 'custom' && !ws.custom} onClick={() => onChange(choose(ws, p))}>
            <b>{NAMES[p]}</b><small>{t(p === 'custom' && !ws.custom ? 'ws_none' : `ws_${p}` as Key)}</small>
          </button>
        ))}
        <hr />
        {changed && <p className="muted small">{t('wsModified', { name: NAMES[ws.preset] })}</p>}
        <button {...close} disabled={same(ws.current, ws.custom)} onClick={() => onChange({ preset: 'custom', current: ws.current, custom: ws.current })}><b>{t(ws.custom ? 'wsUpdate' : 'wsSave')}</b><small>{t('wsSaveHint')}</small></button>
        <button {...close} onClick={() => onChange(choose(ws, 'reading'))}><b>{t('wsReset')}</b><small>{t('wsResetHint')}</small></button>
        {ws.custom && <button {...close} onClick={() => { if (window.confirm(t('wsDeleteAsk'))) onChange({ ...ws, custom: null, preset: ws.preset === 'custom' ? 'reading' : ws.preset }) }}><b>{t('wsDelete')}</b></button>}
      </div>
    </>
  )
}
