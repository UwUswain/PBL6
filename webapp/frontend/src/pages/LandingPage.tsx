import { Link } from 'react-router-dom'

import { Brand, LangSwitch, ThemeSwitch } from '../components/AppShell'
import SliceScroller from '../components/SliceScroller'
import { useI18n, type Key } from '../lib/i18n'

// The public page at / for signed-out visitors: what the app does, for whom, and its limits. Signed-in users never see it
// (HomeRedirect sends them to their own page). Every fact here is a feature of this app or a line of web/config.yaml.

const ICON = {
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  ai: 'M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3M7 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm3 4h4v4h-4z',
  pen: 'm4 20 4-1L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Zm10-13 3 3',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm3 15h2',
  doctor: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0M12 15v4m-2-2h4',
  patient: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0',
  admin: 'M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4',
} as const

function Icon({ d }: { d: string }) {
  return <svg className="land-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
}

const STEPS: [keyof typeof ICON, Key, Key][] = [
  ['upload', 'landStep1Title', 'landStep1Body'],
  ['ai', 'landStep2Title', 'landStep2Body'],
  ['pen', 'landStep3Title', 'landStep3Body'],
  ['phone', 'landStep4Title', 'landStep4Body'],
]

const ROLES: [keyof typeof ICON, Key, Key[]][] = [
  ['doctor', 'landRoleDoctor', ['landDoctor1', 'landDoctor2', 'landDoctor3', 'landDoctor4']],
  ['patient', 'landRolePatient', ['landPatient1', 'landPatient2', 'landPatient3', 'landPatient4']],
  ['admin', 'landRoleAdmin', ['landAdmin1', 'landAdmin2', 'landAdmin3', 'landAdmin4']],
]

// Screenshots of the app on ISLES-2022 case 0201 with its saved V3 result (README "Data and image credits"), one per language.
interface Shot { file: string; alt: Key; phone?: boolean }
const SHOWS: { id: string; eyebrow: Key; title: Key; lead: Key; points: Key[]; shots: Shot[]; caption: Key }[] = [
  { id: 'workspace', eyebrow: 'landWsEyebrow', title: 'landWsTitle', lead: 'landWsLead', points: ['landWs1', 'landWs2', 'landWs3', 'landWs4'],
    shots: [{ file: 'workspace', alt: 'landWsAlt' }], caption: 'landWsCaption' },
  { id: 'patient', eyebrow: 'landPtEyebrow', title: 'landPtTitle', lead: 'landPtLead', points: ['landPt1', 'landPt2', 'landPt3', 'landPt4'],
    shots: [{ file: 'result', alt: 'landPtAlt1', phone: true }, { file: 'brain3d', alt: 'landPtAlt2', phone: true }], caption: 'landPtCaption' },
  { id: 'learn', eyebrow: 'landBrEyebrow', title: 'landBrTitle', lead: 'landBrLead', points: ['landBr1', 'landBr2', 'landBr3', 'landBr4'],
    shots: [{ file: 'learn', alt: 'landBrAlt' }], caption: 'landBrCaption' },
]

const CC_BY = ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'] as const
const CREDITS: [Key, (readonly [string, string])[]][] = [
  ['landCredit1', [['Scientific Data 2022', 'https://doi.org/10.1038/s41597-022-01875-5'], ['Zenodo v2.3', 'https://doi.org/10.5281/zenodo.7153326'], CC_BY]],
  ['landCredit2', []],
  ['landCredit3', []],
  ['landCredit4', [['CerebrA · CC0 1.0', 'https://doi.org/10.12751/g-node.be5e62'], ['Mindboggle-101', 'https://zenodo.org/records/22070005'], CC_BY]],
]

const MODEL: [Key, Key][] = [
  ['landModelArchLabel', 'landModelArch'],
  ['landModelInputLabel', 'landModelInput'],
  ['landModelDataLabel', 'landModelData'],
  ['landModelOutLabel', 'landModelOut'],
]

export default function LandingPage() {
  const { t, lang } = useI18n()
  return (
    <div className="landing">
      <a className="skip-link" href="#land-main">{t('landSkip')}</a>
      <header className="topbar">
        <Brand />
        <nav className="land-nav" aria-label={t('landNavLabel')}>
          <a href="#how">{t('landNavHow')}</a>
          <a href="#screens">{t('landNavScreens')}</a>
          <a href="#roles">{t('landNavRoles')}</a>
          <a href="#model">{t('landNavModel')}</a>
        </nav>
        <div className="topbar-right">
          <ThemeSwitch />
          <LangSwitch />
          <Link className="btn-primary land-signin" to="/login">{t('signIn')}</Link>
        </div>
      </header>

      <main id="land-main">
        <section className="land-section land-hero" aria-labelledby="land-title">
          <div className="land-wrap land-hero-grid">
            <div className="land-copy">
              <h1 id="land-title">{t('landHeroTitle')}</h1>
              <p className="land-lead">{t('landHeroLead')}</p>
              <p className="land-fact">{t('landHeroFact')}</p>
              <div className="land-actions">
                <Link className="btn-primary" to="/login">{t('signIn')}</Link>
                <a className="btn-ghost" href="#how">{t('landCtaHow')}</a>
              </div>
            </div>
            <div className="land-art"><SliceScroller /></div>
          </div>
        </section>

        <section id="how" className="land-section" aria-labelledby="how-title">
          <div className="land-wrap">
            <h2 id="how-title" className="land-h2">{t('landHowTitle')}</h2>
            <p className="land-sub">{t('landHowLead')}</p>
            <ol className="land-steps">
              {STEPS.map(([icon, title, body], i) => (
                <li key={title} className="land-card">
                  <span className="land-step-no">{String(i + 1).padStart(2, '0')}</span>
                  <Icon d={ICON[icon]} />
                  <h3>{t(title)}</h3>
                  <p>{t(body)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="screens" className="land-section land-show" aria-labelledby="screens-title">
          <div className="land-wrap">
            <h2 id="screens-title" className="land-h2">{t('landShowTitle')}</h2>
            <p className="land-sub">{t('landShowLead')}</p>
            {SHOWS.map((f) => (
              <article key={f.id} className="land-feature" aria-labelledby={`show-${f.id}`}>
                <div className="land-feature-copy">
                  <p className="land-eyebrow">{t(f.eyebrow)}</p>
                  <h3 id={`show-${f.id}`}>{t(f.title)}</h3>
                  <p>{t(f.lead)}</p>
                  <ul className="land-list">{f.points.map((k) => <li key={k}>{t(k)}</li>)}</ul>
                </div>
                <figure className="land-shots">
                  <div className={f.shots[0].phone ? 'land-phones' : undefined}>
                    {f.shots.map((s) => (
                      <img key={s.file} className={s.phone ? 'land-phone' : 'land-screen'} src={`/landing/${s.file}-${lang}.webp`} alt={t(s.alt)}
                        width={s.phone ? 780 : 1440} height={s.phone ? 1688 : 900} loading="lazy" decoding="async" />
                    ))}
                  </div>
                  <figcaption>{t(f.caption)}</figcaption>
                </figure>
              </article>
            ))}
          </div>
        </section>

        <section id="roles" className="land-section land-band" aria-labelledby="roles-title">
          <div className="land-wrap">
            <h2 id="roles-title" className="land-h2">{t('landRolesTitle')}</h2>
            <p className="land-sub">{t('landRolesLead')}</p>
            <div className="land-roles">
              {ROLES.map(([icon, title, items]) => (
                <div key={title} className="land-card">
                  <Icon d={ICON[icon]} />
                  <h3>{t(title)}</h3>
                  <ul className="land-list">{items.map((k) => <li key={k}>{t(k)}</li>)}</ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="model" className="land-section" aria-labelledby="model-title">
          <div className="land-wrap land-model">
            <div>
              <h2 id="model-title" className="land-h2">{t('landModelTitle')}</h2>
              <p className="land-sub">{t('landModelLead')}</p>
              <h3>{t('landLimitsTitle')}</h3>
              <ul className="land-list">
                <li>{t('landLimit1')}</li>
                <li>{t('landLimit2')}</li>
                <li>{t('landLimit3')}</li>
              </ul>
            </div>
            <div className="land-card land-model-card">
              <h3>{t('landModelCard')}</h3>
              <dl>
                {MODEL.map(([label, value]) => (
                  <div key={label}><dt>{t(label)}</dt><dd>{t(value)}</dd></div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section id="credits" className="land-section land-credits" aria-labelledby="credits-title">
          <div className="land-wrap">
            <h2 id="credits-title" className="land-h2">{t('landCreditsTitle')}</h2>
            <ul className="land-list">
              {CREDITS.map(([k, links]) => (
                <li key={k}>{t(k)}{links.map(([label, url]) => (
                  <span key={url}> · <a href={url} target="_blank" rel="noreferrer">{label}</a></span>
                ))}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="land-close" aria-labelledby="close-title">
          <div className="land-wrap">
            <h2 id="close-title">{t('landCloseTitle')}</h2>
            <p>{t('landCloseBody')}</p>
            <Link className="btn-primary" to="/login">{t('signIn')}</Link>
          </div>
        </section>
      </main>

      <footer className="land-footer">
        <div className="land-wrap">{t('landFooter')}</div>
      </footer>
    </div>
  )
}
