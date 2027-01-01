import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, Loading } from '../../components/Feedback'
import Pager, { SearchBox } from '../../components/Pager'
import { api, type CaseStatus, type CaseSummary } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'
import { lastPage, pageQuery, usePaged, useUrlParams } from '../../lib/urlParams'
import { showCode } from '../../lib/patient'
import { StatusTag, useBlockerHint, useFormat } from './common'

// Cards in the order a doctor works through them; "processing" groups the two worker states.
const GROUPS: { key: string; label: Key; statuses: CaseStatus[]; tone: string }[] = [
  { key: 'draft', label: 'st_draft', statuses: ['draft'], tone: '' },
  { key: 'ready', label: 'st_ready', statuses: ['ready'], tone: '' },
  { key: 'processing', label: 'grpProcessing', statuses: ['queued', 'running'], tone: 'info' },
  { key: 'awaiting_review', label: 'st_awaiting_review', statuses: ['awaiting_review'], tone: 'warn' },
  { key: 'failed', label: 'st_failed', statuses: ['failed'], tone: 'off' },
  { key: 'approved', label: 'st_approved', statuses: ['approved'], tone: 'ok' },
]

/** C8: every case of mine, counted by status; a card filters the list below. */
export default function CasesPage() {
  const { t } = useI18n()
  const f = useFormat()
  const hint = useBlockerHint()
  const [p, setP] = useUrlParams({ status: '', q: '', page: '1', size: '10' })
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const group = GROUPS.find((g) => g.key === p.status)
  const list = usePaged<CaseSummary>(
    `/cases?q=${encodeURIComponent(p.q)}${group ? `&status=${group.statuses.join(',')}` : ''}&${pageQuery(p.page, p.size)}`)
  useEffect(() => { api<Record<string, number>>('/cases/counts').then(setCounts).catch(() => setCounts({})) }, [])
  const count = (g: (typeof GROUPS)[number]) => g.statuses.reduce((n, s) => n + (counts?.[s] ?? 0), 0)
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0
  const page = Number(p.page) || 1
  useEffect(() => {  // the last page emptied (cases moved on): step back
    if (list.data && list.data.items.length === 0 && page > 1) setP({ page: lastPage(list.data.total, p.size) })
  }, [list.data])  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section>
      <h1>{t('studiesTitle')}</h1>
      <div className="stat-cards" role="group" aria-label={t('status')}>
        <button type="button" className="stat-card" aria-pressed={!group} onClick={() => setP({ status: '', page: '1' }, true)}>
          <span className="n">{counts ? total : '…'}</span><span>{t('grpAll')}</span>
        </button>
        {GROUPS.map((g) => (
          <button key={g.key} type="button" className={`stat-card ${g.tone}`} aria-pressed={group?.key === g.key}
            onClick={() => setP({ status: group?.key === g.key ? '' : g.key, page: '1' }, true)}>
            <span className="n">{counts ? count(g) : '…'}</span><span>{t(g.label)}</span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox value={p.q} label={t('search')} placeholder={t('searchStudies')} onSearch={(q) => setP({ q, page: '1' })} />
      </div>
      <div className="card table-wrap">
        {!list.data ? (list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <Loading />)
          : list.data.items.length === 0 ? <p className="muted pad">{p.q || group ? t('noMatch') : t('noCases')}</p> : (
          <table>
            <thead><tr><th>{t('patient')}</th><th>{t('studyDate')}</th><th>{t('status')}</th><th>{t('updated')}</th></tr></thead>
            <tbody>
              {list.data.items.map((c) => (
                <tr key={c.id} className="row-open">
                  <td><Link className="row-link" to={`/doctor/patients/${c.patient_id}`}>{showCode(c.patient_code)}</Link></td>
                  <td><Link className="case-open" to={`/doctor/cases/${c.id}`} aria-label={t('openCaseOf', { date: f.date(c.study_date ?? c.created_at) })}>{f.date(c.study_date)}</Link></td>
                  <td><StatusTag status={c.status} />{hint(c) && <div className="muted small">{hint(c)}</div>}</td>
                  <td>{f.time(c.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.error && list.data && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.data && <Pager page={page} total={list.data.total} size={p.size} onPage={(n) => setP({ page: String(n) }, true)} onSize={(size) => setP({ size, page: '1' }, true)} />}
    </section>
  )
}
