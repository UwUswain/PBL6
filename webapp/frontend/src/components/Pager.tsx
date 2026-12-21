import { useEffect, useState } from 'react'

import { useI18n } from '../lib/i18n'
import { PAGE_SIZE } from '../lib/urlParams'

/** Previous / next with "21–40 / 134". Hidden when everything fits on one page. */
export default function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const { t } = useI18n()
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (total <= PAGE_SIZE) return null
  return (
    <nav className="pager" aria-label={t('pagination')}>
      <span className="muted small">{t('pageRange', { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, total), total })}</span>
      <button type="button" className="btn-small" disabled={page <= 1} onClick={() => onPage(page - 1)}>← {t('prevPage')}</button>
      <span className="small" aria-current="page">{page} / {pages}</span>
      <button type="button" className="btn-small" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('nextPage')} →</button>
    </nav>
  )
}

/** Search input that updates the list 300 ms after typing stops, not on every key. */
export function SearchBox({ value, onSearch, label, placeholder }: { value: string; onSearch: (q: string) => void; label: string; placeholder?: string }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])  // Back / a shared link changed the address
  useEffect(() => {
    if (text === value) return
    const id = setTimeout(() => onSearch(text), 300)
    return () => clearTimeout(id)
  }, [text])  // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="grow">{label}
      <input type="search" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
    </label>
  )
}
