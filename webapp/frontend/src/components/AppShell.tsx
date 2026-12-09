import { Link, Outlet, useLocation } from 'react-router-dom'

import type { Role } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n, type Key } from '../lib/i18n'

const NAV: Record<Role, { to: string; label: Key }[]> = {
  admin: [{ to: '/admin/users', label: 'navUsers' }, { to: '/admin/audit', label: 'navAudit' }, { to: '/admin/evaluation', label: 'navEvaluation' }, { to: '/admin/monitor', label: 'navMonitor' }],
  doctor: [{ to: '/doctor', label: 'navPatients' }, { to: '/doctor/review', label: 'navReview' }],
  patient: [{ to: '/patient', label: 'navMyResults' }, { to: '/patient/profile', label: 'navProfile' }],
}
const ROLE_LABEL: Record<Role, Key> = { admin: 'roleAdmin', doctor: 'roleDoctor', patient: 'rolePatient' }

export function Brand() {
  const { t } = useI18n()
  return <strong className="brand"><img src="/icon.svg" alt="" width="28" height="28" />{t('appName')}</strong>
}

export function LangSwitch() {
  const { lang, setLang } = useI18n()
  return (
    <div className="lang" role="group" aria-label="Language">
      {(['vi', 'en'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  )
}

export default function AppShell() {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const { pathname } = useLocation()
  if (!user) return null
  // The longest matching entry, so a patient's page still lights up "Patients" and /doctor/review does not.
  const current = NAV[user.role].filter((n) => `${pathname}/`.startsWith(`${n.to}/`)).sort((a, b) => b.to.length - a.to.length)[0]
  return (
    <>
      <a className="skip-link" href="#main">{t('skipToContent')}</a>
      <header className="topbar">
        <Brand />
        <nav aria-label="Main">
          {NAV[user.role].map((n) => (
            <Link key={n.to} to={n.to} aria-current={n === current ? 'page' : undefined}>{t(n.label)}</Link>
          ))}
        </nav>
        <div className="topbar-right">
          <span className="who">{user.display_name} · {t(ROLE_LABEL[user.role])}</span>
          <LangSwitch />
          <button type="button" className="btn-ghost" onClick={logout}>{t('signOut')}</button>
        </div>
      </header>
      <main id="main" className="page" key={pathname}>
        <Outlet />
      </main>
    </>
  )
}
