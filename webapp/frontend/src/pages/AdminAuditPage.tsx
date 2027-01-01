import { useEffect, useState } from 'react'

import { ErrorState, Loading } from '../components/Feedback'
import Pager, { SearchBox } from '../components/Pager'
import { api } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { pageQuery, usePaged, useUrlParams } from '../lib/urlParams'

interface AuditEvent {
  id: string
  created_at: string
  actor_id: string | null
  actor_username: string | null
  action: string
  resource_type: string
  resource_id: string | null
  outcome: 'success' | 'failure'
  ip_address: string | null
  detail: Record<string, unknown> | null
}

const EMPTY = { actor: '', action: '', outcome: '', date_from: '', date_to: '', page: '1', size: '10' }

/** D3: filter by who, what, result and days; all filters live in the address, so a filtered view can be shared. */
export default function AdminAuditPage() {
  const { t, lang } = useI18n()
  const [f, setF] = useUrlParams(EMPTY)
  const [actions, setActions] = useState<string[]>([])
  useEffect(() => { api<string[]>('/admin/audit-actions').then(setActions).catch(() => setActions([])) }, [])
  const query = Object.entries(f).filter(([k, v]) => v && k !== 'page' && k !== 'size').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
  const list = usePaged<AuditEvent>(`/admin/audit-events?${query}${query ? '&' : ''}${pageQuery(f.page, f.size)}`)
  const events = list.data?.items
  const filtered = query !== ''
  const fmt = (iso: string) => new Date(iso).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')
  const pick = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ [k]: e.target.value, page: '1' }, true)

  return (
    <section>
      <h1>{t('auditTitle')}</h1>
      <div className="toolbar filters">
        <SearchBox value={f.actor} label={t('actor')} placeholder={t('username')} onSearch={(actor) => setF({ actor, page: '1' })} />
        <label>{t('action')}
          <select value={f.action} onChange={pick('action')}>
            <option value="">{t('allActions')}</option>
            {[...new Set(actions.map((a) => a.split('.')[0] + '.'))].map((g) => <option key={g} value={g}>{g}*</option>)}
            {actions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label>{t('outcome')}
          <select value={f.outcome} onChange={pick('outcome')}>
            <option value="">{t('allOutcomes')}</option>
            <option value="success">success</option>
            <option value="failure">failure</option>
          </select>
        </label>
        <label>{t('dateFrom')}<input type="date" value={f.date_from} max={f.date_to || undefined} onChange={pick('date_from')} /></label>
        <label>{t('dateTo')}<input type="date" value={f.date_to} min={f.date_from || undefined} onChange={pick('date_to')} /></label>
        {filtered && <button type="button" className="btn-small" onClick={() => setF({ ...EMPTY, size: f.size }, true)}>{t('clearFilters')}</button>}
      </div>
      <div className="card table-wrap">
        {!events ? (list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <Loading rows={6} />)
          : events.length === 0 ? <p className="muted pad">{t('noMatch')}</p> : (
          <table>
            <thead><tr><th>{t('time')}</th><th>{t('actor')}</th><th>{t('action')}</th><th>{t('outcome')}</th><th>{t('ip')}</th><th>Detail</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{fmt(e.created_at)}</td>
                  <td>{e.actor_username ?? <span className="muted">–</span>}</td>
                  <td><code>{e.action}</code></td>
                  <td><span className={`tag ${e.outcome === 'success' ? 'ok' : 'off'}`}>{e.outcome}</span></td>
                  <td>{e.ip_address}</td>
                  <td className="muted small">{e.detail ? JSON.stringify(e.detail) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.data && <Pager page={Number(f.page) || 1} total={list.data.total} size={f.size} onPage={(n) => setF({ page: String(n) }, true)} onSize={(size) => setF({ size, page: '1' }, true)} />}
    </section>
  )
}
