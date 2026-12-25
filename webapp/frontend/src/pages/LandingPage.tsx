import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'

import { Brand, LangSwitch, ThemeSwitch } from '../components/AppShell'
import SliceScroller from '../components/SliceScroller'
import { useI18n, type Key } from '../lib/i18n'

// The public page at / for signed-out visitors: what the app does, for whom, and its limits. Signed-in users never see it
// (HomeRedirect sends them to their own page). Every fact here is a feature of this app or a line of web/config.yaml.

const ICON = {
  doctor: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0M12 15v4m-2-2h4',
  patient: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0',
  admin: 'M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4',
} as const

function Icon({ d }: { d: string }) {
  return <svg className="land-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
}

const STEPS: [Key, Key][] = [
  ['landStep1Title', 'landStep1Body'],
  ['landStep2Title', 'landStep2Body'],
  ['landStep3Title', 'landStep3Body'],
  ['landStep4Title', 'landStep4Body'],
]

/** Workflow sketches for the four steps, drawn in HTML/CSS and marked "Illustration": not the history of a real case. Step 2
 *  fades in the saved V3 mask on two real crops of case 0201's DWI (the same slice without and with the mask). */
function StepDemo({ step }: { step: number }) {
  const { t, lang } = useI18n()
  return (
    <div className={`land-demo land-demo-${step}`} aria-hidden="true">
      <span className="land-demo-tag">{t('landDemoTag')}</span>
      {step === 0 && ['DWI', 'ADC'].map((m, n) => (
        <div key={m} className="land-file" style={{ '--n': n } as CSSProperties}><span>{m}.nii.gz</span><i /><b>✓<span> {t('landDemoUploaded')}</span></b></div>
      ))}
      {step === 1 && <>
        <img src="/landing/step-ai-off.webp" alt="" width={312} height={336} loading="lazy" decoding="async" />
        <img className="land-demo-mask" src="/landing/step-ai-on.webp" alt="" width={312} height={336} loading="lazy" decoding="async" />
        <b className="land-chip">{t('landDemoDraft')}</b>
      </>}
      {step === 2 && [t('landDemoV1'), t('landDemoV2'), `✓ ${t('landDemoApproved')}`].map((x) => <b key={x} className="land-chip">{x}</b>)}
      {step === 3 && <>
        <div className="land-mini-phone"><img src={`/landing/result-${lang}.webp`} alt="" width={780} height={1688} loading="lazy" decoding="async" /></div>
        <b className="land-chip">{t('hasNote')}</b>
      </>}
    </div>
  )
}

const ROLES: [keyof typeof ICON, Key, Key][] = [
  ['doctor', 'landRoleDoctor', 'landRoleDoctorBody'],
  ['patient', 'landRolePatient', 'landRolePatientBody'],
  ['admin', 'landRoleAdmin', 'landRoleAdminBody'],
]

// Screenshots of the app on ISLES-2022 case 0201 with its saved V3 result (README "Data and image credits"), one per language.
interface Shot { file: string; alt: Key; phone?: boolean }
const SHOWS: { id: string; eyebrow: Key; title: Key; lead: Key; points: Key[]; shots: Shot[]; caption: Key }[] = [
  { id: 'workspace', eyebrow: 'landWsEyebrow', title: 'landWsTitle', lead: 'landWsLead', points: ['landWs1', 'landWs2', 'landWs3'],
    shots: [{ file: 'workspace', alt: 'landWsAlt' }], caption: 'landWsCaption' },
  { id: 'patient', eyebrow: 'landPtEyebrow', title: 'landPtTitle', lead: 'landPtLead', points: ['landPt1', 'landPt2', 'landPt3'],
    shots: [{ file: 'result', alt: 'landPtAlt1', phone: true }, { file: 'brain3d', alt: 'landPtAlt2', phone: true }], caption: 'landPtCaption' },
  { id: 'learn', eyebrow: 'landBrEyebrow', title: 'landBrTitle', lead: 'landBrLead', points: ['landBr1', 'landBr2', 'landBr3'],
    shots: [{ file: 'learn', alt: 'landBrAlt' }], caption: 'landBrCaption' },
]

const CC_BY = ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'] as const
const CREDITS: [Key, Key, (readonly [string, string])[]][] = [
  ['landCreditName1', 'landCredit1', [['Scientific Data 2022', 'https://doi.org/10.1038/s41597-022-01875-5'], ['Zenodo v2.3', 'https://doi.org/10.5281/zenodo.7153326'], CC_BY]],
  ['landCreditName2', 'landCredit2', []],
  ['landCreditName3', 'landCredit3', []],
  ['landCreditName4', 'landCredit4', [['CerebrA · CC0 1.0', 'https://doi.org/10.12751/g-node.be5e62'], ['Mindboggle-101', 'https://zenodo.org/records/22070005'], CC_BY]],
]

// Sections in the top menu; the one being read gets aria-current.
const SECTIONS: [string, Key][] = [['how', 'landNavHow'], ['screens', 'landNavScreens'], ['roles', 'landNavRoles'], ['model', 'landNavModel'], ['credits', 'landNavCredits']]

const MODEL: [Key, Key][] = [
  ['landModelArchLabel', 'landModelArch'],
  ['landModelInputLabel', 'landModelInput'],
  ['landModelDataLabel', 'landModelData'],
  ['landModelOutLabel', 'landModelOut'],
]

export default function LandingPage() {
  const { t, lang } = useI18n()
  const [at, setAt] = useState('')
  const [top, setTop] = useState(false)
  const [zoom, setZoom] = useState<{ src: string; alt: string; wide: boolean } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (zoom && !dialog.current?.open) dialog.current?.showModal() }, [zoom])
  // Blocks marked data-reveal get .is-in once their top is on screen (CSS plays the entrance); all at once when motion is
  // reduced. A scroll check, not IntersectionObserver: a fast fling or a jump to an anchor must never leave a block hidden.
  useEffect(() => {
    const els = [...document.querySelectorAll('.landing [data-reveal]:not(.is-in)')]
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    const check = () => {
      frame = 0
      if (!document.querySelector('.land-close')) return  // left the page: React removes the DOM before this effect's cleanup runs
      els.forEach((e) => { if (reduced || e.getBoundingClientRect().top < innerHeight * 0.9) e.classList.add('is-in') })
      setAt(SECTIONS.map(([id]) => id).filter((id) => document.getElementById(id)!.getBoundingClientRect().top < innerHeight * 0.4).pop() ?? '')
      // Back-to-top only once well down the page, and not over the closing call to action or the footer and their links.
      // shortcut: the 60 px corner ignores the safe-area inset, enough for phones without a home bar overlay.
      const overShot = [...document.querySelectorAll('.land-zoom')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth - 60 && r.bottom > innerHeight - 60 && r.top < innerHeight })
      setTop(scrollY > innerHeight * 1.5 && !overShot && document.querySelector('.land-close')!.getBoundingClientRect().top > innerHeight)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check) }
    // A link with #section opened from outside: the browser looked for the section before React drew it.
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()
    check()
    // Also on load and transitionend (captured): a late picture or a block sliding in moves what lies under the ↑ button.
    const again = ['scroll', 'resize', 'load', 'transitionend'] as const
    again.forEach((e) => addEventListener(e, onScroll, { capture: true, passive: true }))
    return () => { again.forEach((e) => removeEventListener(e, onScroll, { capture: true })); cancelAnimationFrame(frame) }
  }, [])
  useEffect(() => {
    document.title = `${t('appName')} · ${t('landHeroTitle')}`
    return () => { document.title = t('appName') }
  }, [t, lang])
  const nav = SECTIONS.map(([id, k]) => <a key={id} href={`#${id}`} aria-current={at === id ? 'true' : undefined}>{t(k)}</a>)
  return (
    <div className="landing">
      <a className="skip-link" href="#land-main">{t('landSkip')}</a>
      <header className="topbar">
        <Brand />
        <nav className="land-nav" aria-label={t('landNavLabel')}>{nav}</nav>
        <div className="topbar-right">
          <ThemeSwitch />
          <LangSwitch />
          <Link className="btn-primary land-signin" to="/login">{t('signIn')}</Link>
          <button type="button" className="btn-ghost land-burger" popoverTarget="land-menu" aria-label={t('landMenu')}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
      </header>
      {/* Small screens: the section links, language and theme behind ☰. The theme button opens the one theme menu. */}
      <div id="land-menu" className="land-menu" popover="auto" onClick={(e) => { if ((e.target as Element).closest('a')) e.currentTarget.hidePopover() }}>
        <nav aria-label={t('landNavLabel')}>{nav}</nav>
        <div className="land-menu-extra">
          <LangSwitch />
          <button type="button" className="btn-ghost land-menu-theme" popoverTarget="theme-menu"><span className="dot" />{t('theme')}</button>
        </div>
      </div>

      <main id="land-main">
        <section className="land-section land-hero" aria-labelledby="land-title">
          <div className="land-wrap land-hero-grid">
            <div className="land-copy">
              <h1 id="land-title"><span className="land-h1-accent">{t('landHeroTitle')}</span> <span>{t('landHeroLine1')}</span> <span>{t('landHeroLine2')}</span></h1>
              <p className="land-lead">{t('landHeroLead')}</p>
              <ul className="land-stats">
                {([['200', 'landStat1'], ['50', 'landStat2'], ['DWI + ADC', 'landStat3']] as const).map(([n, k]) => <li key={k}><b>{n}</b> {t(k)}</li>)}
              </ul>
              <p className="land-stats-note">{t('landStatsNote')} · <a href="#model">{t('landStatsLink')}</a></p>
              <div className="land-actions">
                <Link className="btn-primary" to="/login">{t('signIn')}</Link>
                <a className="btn-ghost" href="#how">{t('landCtaHow')}</a>
              </div>
            </div>
            <div className="land-art">
              <div className="land-layers">
                <img className="land-layer-ws" src={`/landing/workspace-${lang}.webp`} alt="" width={1440} height={900} decoding="async" />
                <div className="land-layer-phone"><img src={`/landing/result-${lang}.webp`} alt="" width={780} height={1688} decoding="async" /></div>
                <p className="land-layer-tag">{t('landHeroLayers')}</p>
              </div>
              <SliceScroller note={<p className="land-legend">{t('landHeroLegend')}</p>}
                credit={<>ISLES-2022 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · <a href="#credits">{t('landHeroCredit')}</a></>} />
            </div>
          </div>
        </section>

        <section id="how" className="land-section" aria-labelledby="how-title">
          <div className="land-wrap">
            <h2 id="how-title" className="land-h2">{t('landHowTitle')}</h2>
            <p className="land-sub">{t('landHowLead')}</p>
            <ol className="land-steps" data-reveal>
              {STEPS.map(([title, body], i) => (
                <li key={title} className="land-card" style={{ '--i': i } as CSSProperties}>
                  <span className="land-step-no">{String(i + 1).padStart(2, '0')}</span>
                  <StepDemo step={i} />
                  <h3>{t(title)}</h3>
                  <p>{t(body)}</p>
                </li>
              ))}
            </ol>
            <p className="land-note">{t('landStepsNote')}</p>
          </div>
        </section>

        <section id="screens" className="land-section land-show" aria-labelledby="screens-title">
          <div className="land-wrap">
            <h2 id="screens-title" className="land-h2">{t('landShowTitle')}</h2>
            <p className="land-sub">{t('landShowLead')}</p>
            {SHOWS.map((f) => (
              <article key={f.id} className={`land-feature land-feature-${f.id}`} aria-labelledby={`show-${f.id}`} data-reveal>
                <div className="land-feature-copy">
                  <h3 id={`show-${f.id}`}><span className="land-eyebrow">{t(f.eyebrow)}<span className="sr-only">: </span></span>{t(f.title)}</h3>
                  <p>{t(f.lead)}</p>
                  <ul className="land-list">{f.points.map((k) => <li key={k}>{t(k)}</li>)}</ul>
                </div>
                <figure className="land-shots">
                  <div className={f.shots[0].phone ? 'land-phones' : undefined}>
                    {f.shots.map((s, n) => {
                      const src = `/landing/${s.file}-${lang}.webp`
                      return (
                        <button key={s.file} type="button" className={`land-zoom ${s.phone ? 'land-phone' : 'land-screen'}`} style={{ '--n': n } as CSSProperties} aria-label={`${t('landZoom')}: ${t(s.alt)}`}
                          onClick={() => setZoom({ src, alt: t(s.alt), wide: !s.phone })}>
                          <img src={src} alt={t(s.alt)} width={s.phone ? 780 : 1440} height={s.phone ? 1688 : 900} loading="lazy" decoding="async" />
                        </button>
                      )
                    })}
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
            <div className="land-roles" data-reveal>
              {ROLES.map(([icon, title, body], i) => (
                <div key={title} className="land-role" style={{ '--i': i } as CSSProperties}>
                  <Icon d={ICON[icon]} />
                  <h3>{t(title)}</h3>
                  <p>{t(body)}</p>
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
              <div className="land-limits">
                <h3>{t('landLimitsTitle')}</h3>
                <ul>
                  <li>{t('landLimit1')}</li>
                  <li>{t('landLimit2')}</li>
                  <li>{t('landLimit4')}</li>
                  <li>{t('landLimit3')}</li>
                </ul>
              </div>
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
            <ul className="land-credit-list">
              {CREDITS.map(([name, k, links]) => (
                <li key={k}><b>{t(name)}</b><span>{t(k)}{links.map(([label, url]) => (
                  <span key={url}> · <a href={url} target="_blank" rel="noreferrer">{label}</a></span>
                ))}</span></li>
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

      <dialog ref={dialog} className="land-lightbox" aria-label={zoom?.alt} onClose={() => setZoom(null)}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        {zoom && <>
          <form method="dialog"><button type="submit" className="btn-small land-lightbox-close" aria-label={t('close')}>✕</button></form>
          <img className={zoom.wide ? 'wide' : undefined} src={zoom.src} alt={zoom.alt} />
        </>}
      </dialog>

      {top && <a className="land-top" href="#land-main" aria-label={t('landTop')}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
      </a>}

      <footer className="land-footer">
        <div className="land-wrap land-footer-grid">
          <div><Brand /><p>{t('landFooterAbout')}</p></div>
          <ul>
            <li><a href="https://github.com/UwUswain/PBL6" target="_blank" rel="noreferrer">GitHub</a></li>
            <li><a href="#credits">{t('landNavCredits')}</a></li>
            <li><a href="#model">{t('landModelTitle')}</a></li>
          </ul>
          <p>{t('landFooterLimit')}</p>
        </div>
      </footer>
    </div>
  )
}
