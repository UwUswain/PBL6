import { useEffect, useState } from 'react'

import { useI18n } from '../lib/i18n'
import { PAGE_SIZES, pageSize } from '../lib/urlParams'

/** Rows per page, previous / next and "21–30 / 134". Hidden when the list fits in the smallest page.
 *  onSize gets the new size; the page goes back to 1 and the filters stay (the caller's setter patches the address). */
export default function Pager({ page, total, size, onPage, onSize }: {
  page: number; total: number; size: string; onPage: (page: number) => void; onSize: (size: string) => void
}) {
  const { t } = useI18n()
  const n = pageSize(size)
  const pages = Math.max(1, Math.ceil(total / n))
  if (total <= PAGE_SIZES[0]) return null
  return (
    <nav className="pager" aria-label={t('pagination')}>
      <label className="pager-size small">{t('rowsPerPage')}
        <select value={n} onChange={(e) => onSize(e.target.value)}>
          {PAGE_SIZES.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <span className="muted small">{t('pageRange', { from: (page - 1) * n + 1, to: Math.min(page * n, total), total })}</span>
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
