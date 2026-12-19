// Drop or pick MRI files, say which sequence each one is, then upload them with a progress bar.
// Standalone on purpose: the doctor's study page (CasePage) can use it later without this file changing.
import { useEffect, useRef, useState, type DragEvent } from 'react'

import { useI18n } from '../lib/i18n'

export type Sequence = 'dwi' | 'adc' | 'flair'
export const SEQUENCES: Sequence[] = ['dwi', 'adc', 'flair']

export interface PendingVolume {
  key: number
  file: File
  seq: Sequence | ''
  progress: number | null  // null until its upload starts
  done: boolean
  error: string
}

/** A first guess from the file name (ISLES style "..._dwi.nii.gz"); the doctor confirms it in the list. */
export function guessSequence(name: string): Sequence | '' {
  const n = name.toLowerCase()
  const hits = SEQUENCES.filter((s) => (s === 'dwi' ? /dwi|trace|b1000/ : new RegExp(s)).test(n))
  return hits.length === 1 ? hits[0] : ''
}

const isNifti = (name: string) => /\.nii(\.gz)?$/i.test(name)

/** The first thing that stops an upload, as an i18n key, or '' when the list can go. */
export function volumeProblem(items: PendingVolume[]): 'dropPickSeq' | 'dropDupSeq' | '' {
  if (items.some((x) => !x.seq)) return 'dropPickSeq'
  const seqs = items.map((x) => x.seq)
  if (new Set(seqs).size !== seqs.length) return 'dropDupSeq'
  return ''
}

let nextKey = 1

export default function VolumeDrop({ items, onChange, disabled }: {
  items: PendingVolume[]
  onChange: (items: PendingVolume[]) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  const [over, setOver] = useState(false)
  const [rejected, setRejected] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)

  // A file dropped just outside the zone would make the browser open it and leave the page.
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault()
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop) }
  }, [])

  function add(files: FileList | null) {
    if (!files || disabled) return
    const list = Array.from(files)
    setRejected(list.filter((f) => !isNifti(f.name)).map((f) => f.name))
    const taken = new Set(items.map((x) => x.seq))
    const added = list.filter((f) => isNifti(f.name)).map((file): PendingVolume => {
      const guess = guessSequence(file.name)
      const seq = guess && !taken.has(guess) ? guess : ''
      if (seq) taken.add(seq)
      return { key: nextKey++, file, seq, progress: null, done: false, error: '' }
    })
    onChange([...items, ...added])
  }

  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }
  const update = (key: number, seq: Sequence | '') => onChange(items.map((x) => (x.key === key ? { ...x, seq, error: '' } : x)))
  const size = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`

  return (
    <div className="volume-drop">
      <div
        className={`drop-zone${over ? ' over' : ''}${disabled ? ' disabled' : ''}`}
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <p>{t('dropHint')}</p>
        <button type="button" className="btn-small" disabled={disabled} onClick={() => input.current?.click()}>{t('dropChoose')}</button>
        <input ref={input} type="file" multiple accept=".nii,.nii.gz" style={{ display: 'none' }} onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      </div>
      {rejected.length > 0 && <p className="form-error small" role="alert">{t('dropRejected', { names: rejected.join(', ') })}</p>}
      {items.length > 0 && (
        <ul className="drop-list">
          {items.map((x) => (
            <li key={x.key} className={x.done ? 'done' : x.error ? 'failed' : undefined}>
              <span className="drop-name" title={x.file.name}>{x.file.name}</span>
              <span className="muted small">{size(x.file.size)}</span>
              <select aria-label={t('dropSeqFor', { name: x.file.name })} value={x.seq} disabled={disabled || x.done}
                onChange={(e) => update(x.key, e.target.value as Sequence | '')}>
                <option value="">{t('dropSeqUnset')}</option>
                {SEQUENCES.map((s) => <option key={s} value={s}>{s.toUpperCase()}{s === 'flair' ? ` (${t('optional')})` : ''}</option>)}
              </select>
              {x.done ? <span className="muted small">✓ {t('dropDone')}</span>
                : x.progress !== null && !x.error ? <progress max={1} value={x.progress} aria-label={x.file.name} />
                : <button type="button" className="btn-small" disabled={disabled} onClick={() => onChange(items.filter((y) => y.key !== x.key))}>{t('dropRemove')}</button>}
              {x.error && <span className="form-error small drop-error">{x.error}</span>}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && <p className="muted small">{t('dropCheckSeq')}</p>}
    </div>
  )
}
