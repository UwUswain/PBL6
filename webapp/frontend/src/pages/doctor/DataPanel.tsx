import { api, type CaseDetail, type ModelInfo } from '../../lib/api'
import { useI18n, type Key } from '../../lib/i18n'
import { useFormat } from './common'

const SEQUENCES = ['dwi', 'adc', 'flair'] as const
const ACTIVE = ['queued', 'running']

/** Left panel, in working order: are the images there, run the AI, how is it going. Details and history stay folded. */
export default function DataPanel({ c, models, modelLabel, model, onModel, locked, busy, onAct }: {
  c: CaseDetail
  models: ModelInfo[]
  modelLabel: (id: string | null) => string
  model: string
  onModel: (name: string) => void
  /** An edit is open. */
  locked: boolean
  busy: string | null
  onAct: (key: string, fn: () => Promise<unknown>) => void
}) {
  const { t, lang } = useI18n()
  const f = useFormat()
  const selected = models.find((m) => m.name === model)
  const have = new Set<string>(c.volumes.map((v) => v.modality))
  const missing = SEQUENCES.filter((seq) => (selected?.required ?? ['dwi', 'adc']).includes(seq) && !have.has(seq)).map((r) => r.toUpperCase())
  const job = c.jobs[0]
  const active = c.jobs.find((j) => ACTIVE.includes(j.state))
  const current = active ?? (job?.state === 'failed' ? job : undefined)
  const history = c.jobs.filter((j) => j !== current)

  const upload = (seq: string, file: File) => onAct(`up-${seq}`, () => {
    const body = new FormData()
    body.append('file', file, file.name)
    return api(`/cases/${c.id}/volumes/${seq}`, { method: 'PUT', body })
  })
  const jobLine = (j: CaseDetail['jobs'][number]) => (
    <div key={j.id} className={`job job-${j.state}`} role={ACTIVE.includes(j.state) ? 'status' : undefined}>
      <strong>{t(`job_${j.state}` as Key)}</strong>
      {j.stage && ` · ${t(`stage_${j.stage}` as Key)}`} · {j.kind === 'recompute' ? t('jobRecompute', { v: j.model_name }) : <span title={j.model_name}>{modelLabel(j.model_name)}</span>} · {f.time(j.created_at)}
      {j.started_at && j.finished_at && ` · ${f.num((Date.parse(j.finished_at) - Date.parse(j.started_at)) / 1000, 1)} s`}
      {j.error && <span className="form-error job-error" title={j.error}> · {j.error}</span>}
      {j.state === 'queued' && (
        <button className="btn-small" onClick={() => onAct('cancel', () => api(`/jobs/${j.id}/cancel`, { method: 'POST' }))}>{t('cancel')}</button>
      )}
      {j.state === 'running' && <progress aria-hidden="true" />}
    </div>
  )

  return (
    <div className="panel-body data-panel">
      <section>
        <h3>{t('stepImages')} <span className={`tag ${missing.length ? 'warn' : 'ok'}`}>{missing.length ? t('dataMissing', { list: missing.join(', ') }) : t('dataReady')}</span></h3>
        <ul className="seqs">
          {SEQUENCES.map((seq) => (
            <li key={seq} className={have.has(seq) ? 'has' : ''}>
              <span><strong>{seq.toUpperCase()}</strong>{seq === 'flair' && <span className="muted small"> ({t('optional')})</span>}</span>
              {!c.inputs_locked && (
                <label className="btn-small file-btn">
                  {busy === `up-${seq}` ? t('uploading') : have.has(seq) ? t('replace') : t('upload')}
                  <input type="file" accept=".nii,.nii.gz,.gz" aria-label={`${t(have.has(seq) ? 'replace' : 'upload')} ${seq.toUpperCase()}`} disabled={!!busy}
                    onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(seq, file); e.target.value = '' }} />
                </label>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>{t('stepRun')}</h3>
        <label>{t('model')}
          <select value={model} onChange={(e) => onModel(e.target.value)} disabled={!!active}>
            {models.map((m) => (
              <option key={m.name} value={m.name} disabled={!m.available}>{m.label}{m.is_default ? ` · ${t('evalDefault')}` : ''}{m.available ? '' : ` — ${t('modelUnavailable')}`}</option>
            ))}
          </select>
        </label>
        {selected?.info?.note?.[lang] && <p className="notice small">{selected.info.note[lang]}</p>}
        <button className={c.masks.length ? 'btn-small' : 'btn-primary'} disabled={!model || !!active || missing.length > 0 || !!c.approval || busy === 'run' || locked}
          onClick={() => onAct('run', () => api(`/cases/${c.id}/jobs`, { method: 'POST', body: JSON.stringify({ model_name: model }) }))}>
          {t('run')}
        </button>
        {c.approval && <p className="muted small">{t('runApproved')}</p>}
        {current && jobLine(current)}
      </section>

      {c.volumes.length > 0 && (
        <details>
          <summary>{t('imageDetails')}</summary>
          {c.volumes.map((v) => <p key={v.modality} className="small"><strong>{v.modality.toUpperCase()}</strong> · {v.shape.join('×')} · {v.spacing_mm.map((s) => s.toFixed(1)).join('×')} mm</p>)}
          {c.inputs_locked && <p className="muted small">{t('locked')}</p>}
        </details>
      )}
      {history.length > 0 && (
        <details>
          <summary>{t('runHistory', { n: history.length })}</summary>
          {history.map(jobLine)}
        </details>
      )}
    </div>
  )
}
