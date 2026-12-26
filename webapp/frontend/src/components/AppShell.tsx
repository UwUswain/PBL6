import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { api, type Role } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n, type Key } from '../lib/i18n'
import { initials } from '../lib/patient'
import { CHOICES, setTheme, type Setting } from '../lib/theme'

const NAV: Record<Role, { to: string; label: Key; icon: string }[]> = {
  admin: [{ to: '/admin/overview', label: 'navOverview', icon: 'M4 4h7v7H4ZM13 4h7v4h-7ZM13 10h7v10h-7ZM4 13h7v7H4Z' }, { to: '/admin/users', label: 'navUsers', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.4a4 4 0 0 1 3 3.6v2' }, { to: '/admin/audit', label: 'navAudit', icon: 'M4 6h16M4 12h16M4 18h10' }, { to: '/admin/evaluation', label: 'navEvaluation', icon: 'M4 20h16M7 16v-5M12 16V5M17 16V9' }, { to: '/admin/monitor', label: 'navMonitor', icon: 'M3 12h4l3-7 4 14 3-7h4' }, { to: '/admin/settings', label: 'navSettings', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6' }],
  doctor: [{ to: '/doctor', label: 'navPatients', icon: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2' }, { to: '/doctor/cases', label: 'navStudies', icon: 'M3 7h18M3 12h18M3 17h18M7 3v18' }, { to: '/doctor/review', label: 'navReview', icon: 'M4 4h16v16H4ZM8 12l3 3 5-6' }],
  patient: [{ to: '/patient', label: 'navMyResults', icon: 'M6 3h8l4 4v14H6ZM9 12h6M9 16h6' }, { to: '/patient/learn', label: 'navLearn', icon: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5ZM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8 7h8M8 11h6' }, { to: '/patient/profile', label: 'navProfile', icon: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2' }],
}
// Doctor's help and account pages: below the work items in the side menu, and in the study page's menu.
const DOCTOR_MORE = [{ to: '/doctor/guide', label: 'navGuide' as Key, icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01' },
  { to: '/doctor/profile', label: 'profileTitle' as Key, icon: '' }]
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

export function ThemeSwitch() {
  const { t } = useI18n()
  const [theme, setState] = useState(() => ({ ...document.documentElement.dataset }))
  return (
    <>
      <button type="button" className="btn-ghost theme-btn" popoverTarget="theme-menu"><span className="dot" />{t('theme')}</button>
      <div id="theme-menu" className="theme-menu" popover="auto">
        {(Object.keys(CHOICES) as Setting[]).map((key) => (
          <fieldset key={key}>
            <legend>{t(key)}</legend>
            {CHOICES[key].map((v) => (
              <label key={v} className="check" data-palette={key === 'palette' ? v : undefined}>
                <input type="radio" name={key} checked={theme[key] === v} onChange={() => { setTheme(key, v); setState({ ...theme, [key]: v }) }} />
                {key === 'palette' && <span className="dot" />}{t(`${key}_${v}` as Key)}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </>
  )
}

/** Everything the top bar and the side menu hold, behind one button: the study page gives their room to the pictures. */
export function MainMenu() {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  if (!user) return null
  return (
    <>
      <button type="button" className="btn-small icon-btn" popoverTarget="main-menu" title={t('mainMenu')} aria-label={t('mainMenu')}>☰</button>
      <div id="main-menu" className="main-menu" popover="auto">
        <Brand />
        <span className="who">{user.display_name} · {t(ROLE_LABEL[user.role])}</span>
        <nav aria-label={t('mainMenu')}>{[...NAV[user.role], ...(user.role === 'doctor' ? DOCTOR_MORE : [])].map((n) => <Link key={n.to} to={n.to}>{t(n.label)}</Link>)}</nav>
        <div className="row-actions"><ThemeSwitch /><LangSwitch /></div>
        <button type="button" className="btn-ghost" data-leave onClick={logout}>{t('signOut')}</button>
      </div>
    </>
  )
}

// The shell remounts on every page (PageBoundary is keyed by path), so the last page and the count live here, per user.
const reviewBadge = { user: '', path: '', count: null as number | null }

export default function AppShell() {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const { pathname } = useLocation()
  const doctor = user?.role === 'doctor'
  const [toReview, setToReview] = useState(reviewBadge.user === user?.id ? reviewBadge.count : null)
  useEffect(() => {
    // Count once on arrival and again on leaving a study or the review list, where approvals change it: no polling.
    const prev = reviewBadge.user === user?.id ? reviewBadge.path : ''
    Object.assign(reviewBadge, { user: user?.id ?? '', path: pathname })
    if (!doctor || (prev && !prev.startsWith('/doctor/cases/') && prev !== '/doctor/review')) return
    const keep = (n: number | null) => { if (reviewBadge.user === user?.id) reviewBadge.count = n; setToReview(n) }
    api<Record<string, number>>('/cases/counts').then((c) => keep(c.awaiting_review ?? 0)).catch(() => keep(null))
  }, [pathname, doctor, user?.id])
  if (!user) return null
  if (pathname.startsWith('/doctor/cases/')) return <main id="main" key={pathname}><Outlet /></main>  // brings its own header and MainMenu
  // The longest matching entry, so a patient's page still lights up "Patients" and /doctor/review does not.
  const items = [...NAV[user.role], ...(doctor ? DOCTOR_MORE : [])]
  const current = items.filter((n) => `${pathname}/`.startsWith(`${n.to}/`)).sort((a, b) => b.to.length - a.to.length)[0]
  return (
    <>
      <a className="skip-link" href="#main">{t('skipToContent')}</a>
      <header className="topbar">
        <Brand />
        <div className="topbar-right">
          <span className="who">{user.display_name} · {t(ROLE_LABEL[user.role])}</span>
          <ThemeSwitch />
          <LangSwitch />
          <button type="button" className="btn-ghost" data-leave onClick={logout}>{t('signOut')}</button>
        </div>
      </header>
      <div className={`shell nav-${user.role}`}>
        <nav className="side-nav" aria-label="Main">
          {NAV[user.role].map((n) => (
            <Link key={n.to} to={n.to} title={t(n.label)} aria-current={n === current ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={n.icon} /></svg><span>{t(n.label)}</span>
              {n.to === '/doctor/review' && toReview ? <b className="nav-badge">{toReview}</b> : null}
            </Link>
          ))}
          {doctor && <>
            <p className="nav-group" aria-hidden="true">{t('navSupport')}</p>
            <Link to={DOCTOR_MORE[0].to} title={t('navGuide')} aria-current={current === DOCTOR_MORE[0] ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={DOCTOR_MORE[0].icon} /></svg><span>{t('navGuide')}</span>
            </Link>
            <Link to={DOCTOR_MORE[1].to} className="nav-account" title={t('profileTitle')} aria-current={current === DOCTOR_MORE[1] ? 'page' : undefined}>
              <span className="avatar" aria-hidden="true">{initials(user.display_name)}</span>
              <span className="nav-who"><b>{user.display_name}</b><small>{t(ROLE_LABEL[user.role])} · {t('profileTitle')} ›</small></span>
              <span className="nav-short">{t('profileTitle')}</span>
            </Link>
          </>}
        </nav>
        <main id="main" className="page" key={pathname}>
          <Outlet />
        </main>
      </div>
    </>
  )
}
