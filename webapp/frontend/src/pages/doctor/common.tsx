import type { CaseStatus, CaseSummary, MaskStats, Region } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'

export function StatusTag({ status }: { status: CaseStatus }) {
  const { t } = useI18n()
  const tone = status === 'approved' ? 'ok' : status === 'failed' ? 'off' : status === 'awaiting_review' ? 'warn' : status === 'queued' || status === 'running' ? 'info' : ''
  return <span className={`tag ${tone}`}>{t(`st_${status}` as Key)}</span>
}

/** One line under the status: what to do before the AI can run (C3). Empty when nothing is missing. */
export function useBlockerHint() {
  const { t } = useI18n()
  return (c: CaseSummary) => {
    const missing = c.run_blockers.filter((b) => b.startsWith('missing:')).map((b) => b.slice(8))
    if (missing.length) return t('blockMissing', { list: missing.join(', ') })
    if (c.status !== 'ready') return ''
    return c.run_blockers.includes('jobs_paused') ? t('blockPaused') : c.run_blockers.includes('no_model') ? t('blockNoModel') : ''
  }
}

export function useFormat() {
  const { lang, t } = useI18n()
  const locale = lang === 'vi' ? 'vi-VN' : 'en-GB'
  return {
    date: (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale) : '–'),
    time: (iso: string) => new Date(iso).toLocaleString(locale),
    /** Without seconds, for patients. */
    when: (iso: string) => new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    num: (x: number, digits = 2) => x.toLocaleString(locale, { maximumFractionDigits: digits }),
    region: (r: Region) => r.region
      ? `${t(`region_${r.region}` as Key)}${r.side ? ' ' + t(`side_${r.side}` as Key) : ''}`
      : '–',
  }
}

/** Region names need a good atlas fit: project software rule, same as the patient page and portal.py; not a clinical threshold. */
export const atlasFitOk = (s: MaskStats) => (s.atlas_fit ?? 0) >= 0.8

/** Lesion volume per lobe-level region, same 5% cut-off as the legacy web; the rest summed in one row. */
export function RegionTable({ stats }: { stats: MaskStats }) {
  const { t } = useI18n()
  const f = useFormat()
  const regions = stats.regions ?? []
  const rest = regions.filter((r) => r.share < 0.05)
  return (
    <>
      <table>
        <thead><tr><th>{t('brainRegion')}</th><th>{t('volume')}</th><th>%</th></tr></thead>
        <tbody>
          {regions.filter((r) => r.share >= 0.05).map((r) => (
            <tr key={`${r.region}-${r.side}`}><td>{r.region ? f.region(r) : t('regionOutside')}</td><td>{f.num(r.ml)} mL</td><td>{Math.round(r.share * 100)}%</td></tr>
          ))}
          {rest.length > 0 && (
            <tr className="muted"><td>{t('regionOthers')}</td><td>{f.num(rest.reduce((a, r) => a + r.ml, 0))} mL</td><td>{Math.round(rest.reduce((a, r) => a + r.share, 0) * 100)}%</td></tr>
          )}
        </tbody>
      </table>
      <p className="muted small">{stats.atlas_fit != null && t('regionNote', { fit: f.num(stats.atlas_fit) })} {!atlasFitOk(stats) && t('regionLowFit')}</p>
    </>
  )
}
