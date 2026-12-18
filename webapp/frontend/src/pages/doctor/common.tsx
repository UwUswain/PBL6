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

/** Lesion volume per lobe-level region, same 5% cut-off as the legacy web. */
export function RegionTable({ stats }: { stats: MaskStats }) {
  const { t } = useI18n()
  const f = useFormat()
  return (
    <>
      <table>
        <thead><tr><th>{t('brainRegion')}</th><th>{t('volume')}</th><th>%</th></tr></thead>
        <tbody>
          {(stats.regions ?? []).filter((r) => r.share >= 0.05).map((r) => (
            <tr key={`${r.region}-${r.side}`}><td>{r.region ? f.region(r) : t('regionOutside')}</td><td>{f.num(r.ml)} mL</td><td>{Math.round(r.share * 100)}%</td></tr>
          ))}
        </tbody>
      </table>
      {stats.atlas_fit != null && (
        <p className="muted small">{t('regionNote', { fit: f.num(stats.atlas_fit) })} {stats.atlas_fit < 0.8 && t('regionLowFit')}</p>
      )}
    </>
  )
}
