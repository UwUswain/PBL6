import { useState } from 'react'

import type { MaskStats, Region } from '../../lib/api'
import { atlasRows, regionKey } from '../../lib/atlas'
import { useI18n } from '../../lib/i18n'
import { atlasFitOk, useFormat } from './common'

/** The doctor's atlas tab: fit on its own line, one bar per region, small regions on demand. The PDF keeps RegionTable. */
export default function AtlasPanel({ stats, onLocate, active, opacitySlot }: { stats: MaskStats; onLocate?: (r: Region) => void; active?: string | null; opacitySlot?: (el: HTMLElement | null) => void }) {
  const { t } = useI18n()
  const f = useFormat()
  const [more, setMore] = useState(false)
  const { major, minor, outside } = atlasRows(stats.regions ?? [])
  const fit = stats.atlas_fit
  const row = (r: Region, sub = false) => {
    const on = !!r.region && regionKey(r) === active  // outlined in the viewer
    return (
      <tr key={`${r.region}-${r.side}`} className={[sub && 'atlas-sub', on && 'active'].filter(Boolean).join(' ') || undefined}>
        <td>
          {r.region ? f.region(r) : t('regionOutside')}
          <span className="atlas-bar" aria-hidden="true"><i style={{ width: `${Math.max(r.share * 100, 1)}%` }} /></span>
        </td>
        <td>{f.num(r.ml)} mL</td>
        <td>{r.share < 0.01 ? '<1%' : `${Math.round(r.share * 100)}%`}</td>
        {onLocate && <td className="row-actions"><button type="button" className="btn-small" aria-pressed={on} title={t('atlasGoTip')} onClick={() => onLocate(r)}>{t('atlasGo')}</button></td>}
      </tr>
    )
  }
  return (
    <div className="atlas-panel">
      <div className="atlas-fit">
        <p><span>{t('atlasFit')}</span> <strong>{fit == null ? t('atlasFitNone') : f.num(fit, 3)}</strong>{/* 3 decimals: 0.796 must not read as 0.8 next to a low-fit warning */}
          {!atlasFitOk(stats) && <> <span className="tag warn">{t(fit == null ? 'regionFitMissing' : 'regionFitLow')}</span></>}</p>
        <p className="small muted">{t('atlasFitNote')}</p>
      </div>
      {opacitySlot && <div ref={opacitySlot} />}
      <table className="atlas-table">
        <thead><tr><th>{t('brainRegion')}</th><th>{t('volume')}</th><th>%</th>{onLocate && <th />}</tr></thead>
        <tbody>
          {!major.length && !minor.length && !outside && <tr><td colSpan={onLocate ? 4 : 3} className="muted">{t('atlasEmpty')}</td></tr>}
          {major.map((r) => row(r))}
          {minor.length > 0 && (
            <tr className="muted">
              <td>
                <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore((v) => !v)}>
                  {more ? '▾' : '▸'} {t('atlasOthers', { n: minor.length })}
                </button>
              </td>
              <td>{f.num(minor.reduce((a, r) => a + r.ml, 0))} mL</td>
              <td>{Math.round(minor.reduce((a, r) => a + r.share, 0) * 100)}%</td>
              {onLocate && <td />}
            </tr>
          )}
          {more && minor.map((r) => row(r, true))}
          {outside && row(outside)}
        </tbody>
      </table>
      {!atlasFitOk(stats) && <p className="small warn">{t('regionLowFit')}</p>}
      <details className="atlas-method small">
        <summary>{t('atlasMethod')}</summary>
        <p className="muted">{t('atlasMethodBody')}</p>
      </details>
    </div>
  )
}
