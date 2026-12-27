import { useRef } from 'react'
import { createPortal } from 'react-dom'

import { useI18n } from '../lib/i18n'
import { publicLink, publicOrigin, signInPath } from '../lib/publicUrl'
import Qr from './Qr'

export type SlipData = {
  patientName: string | null
  patientCode: string
  username: string
  password: string
  issuedBy: string
  issuedAt: string
}

/** The paper handed over with the result report: who it is for, where to sign in, the temporary password.
 *  No result and no clinical data; the QR holds the sign-in address and the username only, never the password. */
function Slip({ data }: { data: SlipData }) {
  const { t, lang } = useI18n()
  const path = signInPath(data.username)
  const link = publicLink(path, import.meta.env.VITE_PUBLIC_URL, window.location.origin)
  const origin = publicOrigin(import.meta.env.VITE_PUBLIC_URL, window.location.origin)
  const issued = new Date(data.issuedAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB',
    { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <article className="access-slip">
      <header className="slip-head">
        <span className="slip-brand"><img src="/icon.svg" alt="" width={30} height={30} />Stroke MRI</span>
        <b className="slip-title">{t('slipTitle')}</b>
      </header>
      <dl className="slip-who">
        <div><dt>{t('slipPatient')}</dt><dd>{data.patientName || '–'}</dd></div>
        <div><dt>{t('patientCode')}</dt><dd>{data.patientCode}</dd></div>
        <div><dt>{t('slipIssued')}</dt><dd>{issued}</dd></div>
        <div><dt>{t('slipIssuer')}</dt><dd>{data.issuedBy}</dd></div>
      </dl>
      <div className="slip-main">
        {link
          ? <figure className="slip-qr"><Qr text={link} /><figcaption>{t('slipScan')}</figcaption></figure>
          : <p className="slip-noqr" role="note">{t('slipNoQr')}</p>}
        <div className="slip-cred">
          <p className="slip-label">{t('username')}</p>
          <p className="slip-mono">{data.username}</p>
          <p className="slip-label">{t('slipTempPassword')}</p>
          <p className="slip-mono slip-pass">{data.password}</p>
          <p className="slip-small">{t('slipDashes')}</p>
        </div>
      </div>
      <ol className="slip-steps">
        <li>{t(link ? 'slipStep1' : 'slipStep1NoQr')}</li>
        <li>{t(link ? 'slipStep2' : 'slipStep2NoQr')}</li>
        <li>{t('slipStep3')}</li>
      </ol>
      {origin && <p className="slip-url">{t('slipFallback', { url: origin })}</p>}
      <p className="slip-privacy">{t('slipPrivacy')}</p>
    </article>
  )
}

/** "View" fills the screen with the slip only (a demo without a printer, or showing it across the desk);
 *  "Print" prints the slip only. Both live inside the dialog that shows the password once. */
export default function AccessSlipButtons({ data }: { data: SlipData }) {
  const { t } = useI18n()
  const view = useRef<HTMLDialogElement>(null)
  const print = () => {
    const root = document.documentElement
    const done = () => { root.classList.remove('printing-slip'); window.removeEventListener('afterprint', done) }
    root.classList.add('printing-slip')
    window.addEventListener('afterprint', done)
    window.print()
  }
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => view.current?.showModal()}>{t('slipView')}</button>
      <button type="button" className="btn-small" onClick={print}>{t('slipPrint')}</button>
      <dialog ref={view} className="slip-view" aria-label={t('slipTitle')}>
        <Slip data={data} />
        <div className="row-actions slip-view-actions">
          <button type="button" className="btn-small" onClick={print}>{t('slipPrint')}</button>
          <button type="button" className="btn-primary" onClick={() => view.current?.close()}>{t('close')}</button>
        </div>
      </dialog>
      {createPortal(<div className="print-slip"><Slip data={data} /></div>, document.body)}
    </>
  )
}
