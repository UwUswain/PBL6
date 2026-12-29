import { Link } from 'react-router-dom'

import { useAuth } from '../../lib/auth'
import { useI18n, type Key } from '../../lib/i18n'
import { initials } from '../../lib/patient'
import { useFormat } from './common'

/** The signed-in doctor's own account, read only: name and role are set by the administrator (they sign approvals). */
export function DoctorProfile() {
  const { user } = useAuth()
  const { t } = useI18n()
  const f = useFormat()
  if (!user) return null
  const rows: [Key, string][] = [
    ['displayName', user.display_name],
    ['username', user.username],
    ['role', t('roleDoctor')],
    ['status', t(user.is_active ? 'active' : 'disabled')],
    ['accountCreated', f.date(user.created_at)],
  ]
  return (
    <section className="profile-page">
      <h1>{t('profileTitle')}</h1>
      <div className="card">
        <div className="profile-who">
          <span className="avatar" aria-hidden="true">{initials(user.display_name)}</span>
          <div><strong>{user.display_name}</strong><span className="muted">{t('roleDoctor')}</span></div>
        </div>
        <h2>{t('accountInfo')}</h2>
        <dl className="info-grid">{rows.map(([k, v]) => <div key={k}><dt className="muted small">{t(k)}</dt><dd>{v}</dd></div>)}</dl>
      </div>
      <div className="card">
        <h2>{t('security')}</h2>
        <p className="muted">{t('securityHint')}</p>
        <Link className="btn-ghost" to="/change-password">{t('changeTitle')}</Link>
      </div>
      <p className="muted small">{t('profileAdminHint')}</p>
    </section>
  )
}

const STEPS: Key[] = ['guideStep1', 'guideStep2', 'guideStep3', 'guideStep4', 'guideStep5', 'guideStep6', 'guideStep7', 'guideStep8']

/** How to use the doctor screens: only what the app does today (checked against the code on 26/12), no medical advice. */
export function DoctorGuide() {
  const { t } = useI18n()
  return (
    <section className="guide-page">
      <h1>{t('guideTitle')}</h1>
      <p className="muted">{t('guideLead')}</p>
      <div className="card">
        <h2>{t('guideFlowTitle')}</h2>
        <ol className="guide-steps">{STEPS.map((k) => <li key={k}>{t(k)}</li>)}</ol>
      </div>
      <div className="card">
        <h2>{t('guideVersionsTitle')}</h2>
        <ul>
          <li>{t('guideVersionAi')}</li>
          <li>{t('guideVersionEdit')}</li>
          <li>{t('guideVersionApproved')}</li>
        </ul>
      </div>
      <div className="card">
        <h2>{t('guideViewerTitle')}</h2>
        <p>{t('viewerHelp')}</p>
        <p className="muted small">{t('viewerHint')}</p>
      </div>
      <p className="notice">{t('guideReminder')}</p>
    </section>
  )
}
