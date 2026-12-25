import { useEffect, useState, type ReactNode } from 'react'

import { useI18n } from '../lib/i18n'

// public/brain-slices.webp: 24 axial DWI slices of ISLES-2022 case 0039, 6 per row, expert label in red.
const COLS = 6, ROWS = 4, COUNT = COLS * ROWS, LESION = 14

/** Login artwork: scrolls once up to the slice with the largest lesion, then the visitor can scrub through. */
export default function SliceScroller({ note, credit }: { note?: ReactNode; credit?: ReactNode }) {
  const { t } = useI18n()
  const [i, setI] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? LESION : 0))
  const [playing, setPlaying] = useState(i === 0)
  useEffect(() => {
    if (!playing || i >= LESION) return
    const id = setTimeout(() => setI(i + 1), 110)
    return () => clearTimeout(id)
  }, [playing, i])

  return (
    <figure className="slices">
      <div className="slice" role="img" aria-label={t('loginArtAlt')}
        style={{ backgroundPosition: `${((i % COLS) / (COLS - 1)) * 100}% ${(Math.floor(i / COLS) / (ROWS - 1)) * 100}%` }} />
      {note}
      <label>{t('loginSlice', { i: i + 1, n: COUNT })}
        <input type="range" min={0} max={COUNT - 1} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)) }} />
      </label>
      {/* The landing passes a one-line credit: its full text sits in the page's sources section */}
      <figcaption>{credit ?? <>{t('loginArtCredit')} <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · <a href="https://doi.org/10.5281/zenodo.7153326" target="_blank" rel="noreferrer">Zenodo</a></>}</figcaption>
    </figure>
  )
}
