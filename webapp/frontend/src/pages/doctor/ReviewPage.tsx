import { useEffect } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, Loading } from '../../components/Feedback'
import Pager from '../../components/Pager'
import type { CaseSummary } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { lastPage, pageQuery, usePaged, useUrlParams } from '../../lib/urlParams'
import { showCode } from '../../lib/patient'
import { StatusTag, useFormat } from './common'

/** The review queue, one page at a time like the other lists: no study is left out past the API's page limit. */
export default function ReviewPage() {
  const { t } = useI18n()
  const f = useFormat()
  const [p, setP] = useUrlParams({ page: '1', size: '10' })
  const page = Number(p.page) || 1
  const list = usePaged<CaseSummary>(`/cases?status=awaiting_review&${pageQuery(p.page, p.size)}`)
  const cases = list.data?.items
  useEffect(() => {  // the last page emptied (studies were reviewed): step back
    if (list.data && list.data.items.length === 0 && page > 1) setP({ page: lastPage(list.data.total, p.size) })
  }, [list.data])  // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section>
      <h1>{t('reviewTitle')}</h1>
      <div className="card table-wrap">
        {!cases ? (list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : <Loading />) : cases.length === 0 ? <p className="muted pad">{t('noReview')}</p> : (
          <table>
            <thead><tr><th>{t('patient')}</th><th>{t('studyDate')}</th><th>{t('status')}</th><th>{t('updated')}</th></tr></thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id} className="row-open">
                  <td><Link className="row-link" to={`/doctor/patients/${c.patient_id}`}>{showCode(c.patient_code)}</Link></td>
                  <td><Link className="case-open" to={`/doctor/cases/${c.id}`} aria-label={t('openCaseOf', { date: f.date(c.study_date ?? c.created_at) })}>{f.date(c.study_date)}</Link></td>
                  <td><StatusTag status={c.status} /></td>
                  <td>{f.time(c.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.error && cases && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.data && <Pager page={page} total={list.data.total} size={p.size} onPage={(n) => setP({ page: String(n) }, true)} onSize={(size) => setP({ size, page: '1' }, true)} />}
    </section>
  )
}
