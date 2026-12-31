import { useCallback, useEffect, useState } from 'react'

import { api } from '../lib/api'
import { useErrorText } from '../lib/errors'
import { useI18n } from '../lib/i18n'
import { useFormat } from './doctor/common'

interface Summary {
  n: number
  failed: number
  // Missing when no case could be scored.
  dice_mean: number
  dice_median: number
  dice_sd: number
  hd95_mm: number
  avd_ml: number
  lesion_f1: number
  seconds: number
  missed: { from_ml: number; to_ml: number | null; total: number; missed: number }[]
  no_lesion_cases: number
  no_lesion_false_alarms: number
  worst: { case_id: string; dice: number; gt_ml: number; pred_ml: number }[]
}

interface Run {
  id: string
  set_name: string
  model_name: string
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  done: number
  total: number
  checkpoints_used: number
  checkpoints_total: number
  summary: Summary | null
  error: string | null
  finished_at: string | null
}

interface Data {
  sets: { name: string; label: string; case_count: number }[]
  models: { name: string; label: string; available: boolean; is_default: boolean }[]
  runs: Run[]
}

const isActive = (r?: Run) => r?.state === 'queued' || r?.state === 'running'

export default function AdminEvaluationPage() {
  const { t } = useI18n()
  const f = useFormat()
  const errText = useErrorText()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [setName, setSetName] = useState('')
  const [picked, setPicked] = useState<string[] | null>(null)  // null = untouched: every model without a result
  const [threshold, setThreshold] = useState('')
  const [open, setOpen] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => api<Data>('/admin/evaluations').then((d) => {
    setData(d)
    setSetName((s) => s || (d.sets.find((x) => x.case_count) ?? d.sets[0])?.name || '')
  }).catch((e) => setError(errText(e))), [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])

  const running = !!data?.runs.some(isActive)
  useEffect(() => {
    if (!running) return
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [running, load])

  async function send(path: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      await api(path, { method: 'POST', body: body && JSON.stringify(body) })
      setPicked(null)
      await load()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  if (!data) return <section><h1>{t('evalTitle')}</h1>{error ? <p className="form-error" role="alert">{error}</p> : <p className="muted">{t('loading')}</p>}</section>

  const set = data.sets.find((s) => s.name === setName)
  const rows = data.models
    .map((m) => ({ m, run: data.runs.find((r) => r.set_name === setName && r.model_name === m.name) }))
    .sort((a, b) => (b.run?.summary?.dice_mean ?? -1) - (a.run?.summary?.dice_mean ?? -1))
  const chosen = picked ?? rows.filter(({ m, run }) => m.available && !run?.summary && !isActive(run)).map(({ m }) => m.name)
  const toggle = (name: string) => setPicked(chosen.includes(name) ? chosen.filter((x) => x !== name) : [...chosen, name])
  const limit = threshold === '' ? null : Number(threshold)

  return (
    <section>
      <h1>{t('evalTitle')}</h1>
      <p className="muted">{t('evalIntro')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {data.sets.length === 0 ? <p className="notice">{t('evalNoSets')}</p> : (
        <div className="card toolbar">
          <label className="grow">{t('evalSet')}
            <select value={setName} onChange={(e) => { setSetName(e.target.value); setPicked(null) }}>
              {data.sets.map((s) => <option key={s.name} value={s.name}>{s.label}{s.case_count ? '' : ` (${t('evalSetMissing')})`}</option>)}
            </select>
          </label>
          <label>{t('evalTryThreshold')}
            <input type="number" min={0} max={1} step={0.01} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </label>
          <button type="button" className="btn-primary" disabled={busy || !set?.case_count || chosen.length === 0}
            onClick={() => send('/admin/evaluations', { set_name: setName, model_names: chosen })}>
            {t('evalRun', { n: chosen.length })}
          </button>
          {running && <button type="button" className="btn-small" disabled={busy} onClick={() => send('/admin/evaluations/cancel')}>{t('evalStop')}</button>}
        </div>
      )}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th></th><th>{t('model')}</th><th>{t('evalDice')}</th><th>{t('evalMedian')}</th><th>HD95 (mm)</th>
              <th>{t('evalAvd')}</th><th>{t('evalF1')}</th><th>{t('evalSeconds')}</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, run }) => {
              const s = run?.summary?.n ? run.summary : null
              return [
                <tr key={m.name}>
                  <td><input type="checkbox" aria-label={m.label} disabled={!m.available || isActive(run)} checked={chosen.includes(m.name)} onChange={() => toggle(m.name)} /></td>
                  <td>
                    {m.label} {m.is_default && <span className="tag ok">{t('evalDefault')}</span>}
                    {!m.available && <span className="tag off">n/a</span>}
                    {run && run.checkpoints_used < run.checkpoints_total && (
                      <div className="muted small">{t('evalPartial', { n: run.checkpoints_used, total: run.checkpoints_total })}</div>
                    )}
                    {run?.error && <div className="form-error small">{run.error}</div>}
                  </td>
                  {s ? (
                    <>
                      <td className="nowrap">
                        <strong>{f.num(s.dice_mean, 3)}</strong> ± {f.num(s.dice_sd, 3)}{' '}
                        {limit !== null && <span className={`tag ${s.dice_mean >= limit ? 'ok' : 'off'}`}>{t(s.dice_mean >= limit ? 'evalPass' : 'evalFail')}</span>}
                      </td>
                      <td>{f.num(s.dice_median, 3)}</td>
                      <td>{f.num(s.hd95_mm, 1)}</td>
                      <td>{f.num(s.avd_ml)}</td>
                      <td>{f.num(s.lesion_f1, 3)}</td>
                      <td>{f.num(s.seconds, 1)}</td>
                      <td className="nowrap"><button type="button" className="btn-small" aria-expanded={open === m.name} onClick={() => setOpen(open === m.name ? '' : m.name)}>{t('evalDetails')}</button></td>
                    </>
                  ) : (
                    <td colSpan={7}>
                      {!run ? <span className="muted">{t('evalNone')}</span>
                        : isActive(run) ? (
                          <div className="eval-progress">
                            <span>{run.state === 'queued' ? t('evalQueued') : t('evalProgress', { i: run.done, n: run.total || '…' })}</span>
                            <progress max={run.total || 1} value={run.done} />
                          </div>
                        )
                          : <span className="tag off">{t(run.state === 'cancelled' ? 'evalCancelled' : 'failed')}</span>}
                    </td>
                  )}
                </tr>,
                s && open === m.name && (
                  <tr key={`${m.name}-d`}>
                    <td></td>
                    <td colSpan={8}>
                      <p><strong>{t('evalScored', { n: s.n, failed: s.failed })}</strong></p>
                      <p>
                        {t('evalMissed')}{' '}
                        {s.missed.map((b) => `${b.to_ml === null ? `≥ ${b.from_ml}` : `${b.from_ml}–${b.to_ml}`} mL: ${b.missed}/${b.total}${b.total ? ` (${f.num((100 * b.missed) / b.total, 0)}%)` : ''}`).join(' · ')}
                      </p>
                      <p>{s.no_lesion_cases ? t('evalFalseAlarms', { n: s.no_lesion_false_alarms, total: s.no_lesion_cases }) : t('evalNoEmpty')}</p>
                      <p>{t('evalWorst')}</p>
                      <ul>
                        {s.worst.map((c) => <li key={c.case_id}><code>{c.case_id}</code>: Dice {f.num(c.dice, 3)}, {t('evalVolumes', { gt: f.num(c.gt_ml), pred: f.num(c.pred_ml) })}</li>)}
                      </ul>
                    </td>
                  </tr>
                ),
              ]
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">{t('evalNotes')}</p>
    </section>
  )
}
