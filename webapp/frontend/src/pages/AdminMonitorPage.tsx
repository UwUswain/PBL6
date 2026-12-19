import { useEffect, useState } from 'react'

import { api } from '../lib/api'
import { ErrorState, Loading } from '../components/Feedback'
import { useErrorText } from '../lib/errors'
import { useI18n, type Key } from '../lib/i18n'

interface ModelRow {
  name: string
  label: string
  available: boolean
  is_default: boolean
  metrics: { source?: string; values?: Record<string, number> } | null  // research validation
  provenance: string | null
  evaluation: { set: string; n: number; dice_mean: number } | null  // scored by this app's own pipeline
  runs: number
  succeeded: number
  failed: number
  avg_seconds: number | null
}

interface Monitor {
  counts: Record<string, number>
  stale: number
  workers: { worker_id: string; last_seen: string | null; running: number; done: number }[]
  models: ModelRow[]
  recent: { id: string; model_name: string; state: string; stage: string | null; error: string | null;
    worker_id: string | null; created_at: string; seconds: number | null }[]
}

const STATE_TAG: Record<string, string> = { succeeded: 'ok', failed: 'off', running: 'info', queued: 'info' }

export default function AdminMonitorPage() {
  const { t, lang } = useI18n()
  const [data, setData] = useState<Monitor | null>(null)
  const [error, setError] = useState('')

  const errText = useErrorText()
  const load = () => api<Monitor>('/admin/monitor').then((d) => { setData(d); setError('') }).catch((e) => setError(errText(e)))
  useEffect(() => { load() }, [])

  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB') : '')
  const sec = (s: number | null) => (s == null ? '—' : `${s.toFixed(1)} s`)

  return (
    <section>
      <div className="page-head">
        <h1>{t('monitorTitle')}</h1>
        <button type="button" className="btn-small" onClick={load}>{t('refresh')}</button>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!data ? !error && <Loading rows={4} /> : (
        <>
          <h2>{t('jobCounts')}</h2>
          <dl className="stats">
            {['queued', 'running', 'succeeded', 'failed'].map((state) => (
              <div key={state}><dt>{t(`job_${state}` as Key)}</dt><dd>{data.counts[state] ?? 0}</dd></div>
            ))}
          </dl>
          {data.stale > 0 && <p className="form-error" role="alert">{t('staleJobs', { n: data.stale })}</p>}

          <h2>{t('workers')}</h2>
          <div className="card table-wrap">
            {data.workers.length === 0 ? <p className="muted">{t('noWorkers')}</p> : (
              <table>
                <thead><tr><th>ID</th><th>{t('lastSeen')}</th><th>{t('running')}</th><th>{t('done')}</th></tr></thead>
                <tbody>
                  {data.workers.map((w) => (
                    <tr key={w.worker_id}><td><code>{w.worker_id}</code></td><td>{fmt(w.last_seen)}</td><td>{w.running}</td><td>{w.done}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <h2>{t('benchmark')}</h2>
          <div className="card table-wrap">
            <table>
              <thead><tr><th>{t('model')}</th><th>{t('valMetrics')}</th><th>{t('pipelineScore')}</th><th>{t('runs')}</th><th>{t('failed')}</th><th>{t('avgTime')}</th></tr></thead>
              <tbody>
                {data.models.map((m) => (
                  <tr key={m.name}>
                    <td>
                      {m.label} {m.is_default && <span className="tag ok">{t('evalDefault')}</span>}
                      {!m.available && <span className="tag off">n/a</span>}
                      {m.provenance && <div className="muted small">{m.provenance}</div>}
                    </td>
                    <td>
                      {Object.entries(m.metrics?.values ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}
                      {m.metrics?.source && <div className="muted small">{m.metrics.source}</div>}
                    </td>
                    <td>
                      {m.evaluation ? `dice ${m.evaluation.dice_mean.toFixed(3)}` : t('notEvaluated')}
                      {m.evaluation && <div className="muted small">{m.evaluation.set}, n={m.evaluation.n}</div>}
                    </td>
                    <td>{m.runs}</td>
                    <td>{m.failed}</td>
                    <td>{sec(m.avg_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2>{t('recentJobs')}</h2>
          <div className="card table-wrap">
            <table>
              <thead><tr><th>{t('time')}</th><th>{t('model')}</th><th>{t('status')}</th><th>Worker</th><th>{t('avgTime')}</th></tr></thead>
              <tbody>
                {data.recent.map((j) => (
                  <tr key={j.id}>
                    <td className="nowrap">{fmt(j.created_at)}</td>
                    <td><code>{j.model_name}</code></td>
                    <td>
                      <span className={`tag ${STATE_TAG[j.state] ?? ''}`}>{t(`job_${j.state}` as Key)}{j.stage ? ` · ${t(`stage_${j.stage}` as Key)}` : ''}</span>
                      {j.error && <div className="muted small">{j.error}</div>}
                    </td>
                    <td><code>{j.worker_id}</code></td>
                    <td>{sec(j.seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
