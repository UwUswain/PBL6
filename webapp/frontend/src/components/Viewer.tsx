import { DRAG_MODE, Niivue, NVImage, SHOW_RENDER, type NiiVueLocation } from '@niivue/niivue'
import { useCallback, useEffect, useRef, useState } from 'react'

import { api, ApiError } from '../lib/api'
import { loadImage } from '../lib/nifti'
import { useI18n, type Key } from '../lib/i18n'
import { axialSlices, largestSlice, midlineX, splitLesions, type Lesion } from '../lib/lesions'
import { percentileRange, toWL } from '../lib/windowing'

export type Modality = 'dwi' | 'adc' | 'flair'
/** idle: not editing; editing: open, nothing changed; dirty: unsaved changes; saving: upload in flight. */
export type EditState = 'idle' | 'editing' | 'dirty' | 'saving'
type Panel = 'coronal' | 'sagittal' | 'axial' | 'render'
const PANELS: Panel[] = ['coronal', 'sagittal', 'axial', 'render']
// Must match .vw-cells in index.css: gap between cells, header strip, inner padding (px).
const GAP = 10, HEAD = 31, PAD = 6
type Mouse = 'crosshair' | 'windowing' | 'pan'
type Preset = 'auto' | 'bright' | 'dark' | ''  // '' = set by hand
// Percentiles of the image's own non-zero voxels: MRI has no fixed intensity scale like CT's HU.
const PRESETS: Record<'bright' | 'dark', [number, number]> = { bright: [50, 99.9], dark: [1, 50] }

interface Props {
  caseId: string
  modalities: Modality[]
  maskId?: string | null
  /** Lesion count the server computed for this mask, to cross-check the browser's split. */
  lesionCount?: number
  /** Second mask, to compare two results of the same study. */
  compareId?: string | null
  /** Receives a picture of the current view (PNG data URL) for the printed report. */
  onReport?: (image: string, radiological: boolean) => void
  /** Doctor may edit (an AI mask exists, not approved, no job running). */
  editable?: boolean
  /** Called after an edit was saved as a new version. */
  onEditSaved?: () => void
  /** Reports the edit session so the page can lock version switching and approval. */
  onEditStateChange?: (state: EditState) => void
  /** Label of the shown version (e.g. "v2"), written into the new version's note as its source. */
  maskLabel?: string
}

/** Raw voxel -> world mm with the file's affine; NiiVue reorients images, so raw voxels cannot go to frac directly. */
function voxelMm(mask: NVImage, [i, j, k]: number[]): number[] {
  return mask.hdr!.affine.slice(0, 3).map((r) => r[0] * i + r[1] * j + r[2] * k + r[3])
}

interface Agreement { dice: number; both: number; onlyA: number; onlyB: number }  // volumes in mL

/** Voxel-wise agreement of two masks (null when not on the same grid). Turns b into a label map: 1 = only a, 2 = only b, 3 = both. */
function agreement(a: NVImage, b: NVImage): Agreement | null {
  const x = a.img as ArrayLike<number>, y = b.img as unknown as number[]
  if (x.length !== y.length) return null
  let both = 0, onlyA = 0, onlyB = 0
  for (let i = 0; i < x.length; i++) {
    const label = (x[i] > 0 ? 1 : 0) + (y[i] > 0 ? 2 : 0)
    if (label === 3) both++; else if (label === 2) onlyB++; else if (label === 1) onlyA++
    y[i] = label
  }
  // Same colours as .sw in index.css: blue/orange/purple (Okabe–Ito) stay apart for red–green colour blindness.
  b.setColormapLabel({ R: [0, 0, 230, 204], G: [0, 114, 159, 121], B: [0, 178, 0, 167], A: [0, 255, 255, 255], I: [0, 1, 2, 3], labels: ['', 'A', 'B', 'A+B'] })
  const px = a.hdr!.pixDims, ml = Math.abs(px[1] * px[2] * px[3]) / 1000
  const sum = 2 * both + onlyA + onlyB
  return { dice: sum ? (2 * both) / sum : 1, both: both * ml, onlyA: onlyA * ml, onlyB: onlyB * ml }
}

export default function Viewer({ caseId, modalities, maskId, lesionCount, compareId, editable = false, onEditSaved, onReport, onEditStateChange, maskLabel }: Props) {
  const { t, lang } = useI18n()
  const canvas = useRef<HTMLCanvasElement>(null)
  const nvRef = useRef<Niivue | null>(null)
  const cache = useRef<Partial<Record<Modality, NVImage>>>({})
  const maskRef = useRef<NVImage | null>(null)
  const compareRef = useRef<NVImage | null>(null)
  const slicesRef = useRef<[number, number, number, number][]>([])
  const positioned = useRef(false)  // the opening slice is chosen once per case, never on version or layout changes
  const maxRef = useRef<Panel | null>(null)
  const [bg, setBg] = useState<Modality>(modalities.includes('dwi') ? 'dwi' : modalities[0])
  const bgRef = useRef(bg)
  bgRef.current = bg
  const [showMask, setShowMask] = useState(() => { try { return localStorage.getItem('viewer-showMask') !== '0' } catch { return true } })
  const [opacity, setOpacity] = useState(0.5)
  const [maxPanel, setMaxPanel] = useState<Panel | null>(null)
  const [radiological, setRadiological] = useState(true)  // screen left = patient right, as in reading rooms
  const [loc, setLoc] = useState<{ mm: number[]; value?: number; inMask?: boolean } | null>(null)
  const [status, setStatus] = useState<string>('')
  const [lesionInfo, setLesionInfo] = useState({ index: -1, count: 0 })
  const [agree, setAgree] = useState<Agreement | null>(null)
  const [lesions, setLesions] = useState<Lesion[]>([])
  const [activeLesion, setActiveLesion] = useState(-1)
  const [allLesions, setAllLesions] = useState(false)
  const [mouse, setMouse] = useState<Mouse>('crosshair')
  const [presets, setPresets] = useState<Partial<Record<Modality, Preset>>>({})
  const [wl, setWl] = useState<{ w: number; l: number } | null>(null)
  const [editing, setEditing] = useState(false)
  const [tool, setTool] = useState<'draw' | 'erase'>('draw')
  const [pen, setPen] = useState(2)
  const [liveMl, setLiveMl] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  // The edit session is tied to the version it started from, not to whatever the page shows later.
  const [base, setBase] = useState<{ id: string; label: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  const baseBitmap = useRef<Uint8Array | null>(null)

  const updateLive = useCallback(() => {
    const nv = nvRef.current, mask = maskRef.current
    if (!nv?.drawBitmap || !mask) { setLiveMl(null); return }
    let n = 0, changed = false
    const start = baseBitmap.current
    for (let i = 0; i < nv.drawBitmap.length; i++) {
      if (nv.drawBitmap[i]) n++
      if (start && (nv.drawBitmap[i] > 0) !== (start[i] > 0)) changed = true
    }
    const px = mask.hdr!.pixDims
    setLiveMl((n * Math.abs(px[1] * px[2] * px[3])) / 1000)
    setDirty(changed)  // undo back to the start counts as clean
  }, [])

  const layout = useCallback((nv: Niivue, max: Panel | null) => {
    const W = nv.canvas!.clientWidth || 1, H = nv.canvas!.clientHeight || 1
    const type = { coronal: nv.sliceTypeCoronal, sagittal: nv.sliceTypeSagittal, axial: nv.sliceTypeAxial, render: nv.sliceTypeRender }
    const cells: [number, number, Panel][] = max ? [[0, 0, max]] : [[0, 0, 'coronal'], [1, 0, 'sagittal'], [0, 1, 'axial'], [1, 1, 'render']]
    const cw = max ? W : (W - GAP) / 2, ch = max ? H : (H - GAP) / 2
    nv.setCustomLayout(cells.map(([col, row, p]) => ({
      sliceType: type[p],
      position: [(col * (cw + GAP) + PAD) / W, (row * (ch + GAP) + HEAD) / H, (cw - 2 * PAD) / W, (ch - HEAD - PAD) / H],
    })))
  }, [])

  const showWl = useCallback(() => {
    const v = nvRef.current?.volumes[0]
    setWl(v ? toWL({ min: v.cal_min!, max: v.cal_max! }) : null)
  }, [])

  const goTo = useCallback((nv: Niivue, mm: number[]) => {
    nv.scene.crosshairPos = nv.mm2frac(mm as unknown as Parameters<Niivue['mm2frac']>[0], 0, true)
    nv.drawScene()
    nv.createOnLocationChange()  // refresh the position line for jumps made in code
  }, [])

  // Create NiiVue once.
  useEffect(() => {
    const nv = new Niivue({
      backColor: [0, 0, 0, 0],  // transparent: the black cells underneath draw the panels
      show3Dcrosshair: true,
      crosshairColor: [1, 0.78, 0.25, 0.75],
      crosshairWidth: 0.75,
      isColorbar: false,
      dragAndDropEnabled: false,
      multiplanarShowRender: SHOW_RENDER.ALWAYS,
      isRadiologicalConvention: true,  // a view transform on the RAS-resliced scene (from the affine), not a flip of the data
      showAllOrientationMarkers: true,  // R/L, A/P, S/I on every side of each slice
    })
    nvRef.current = nv
    if (import.meta.env.DEV) (window as unknown as { __nv?: Niivue }).__nv = nv  // dev-only hook for browser tests
    let observer: ResizeObserver | null = null
    nv.attachToCanvas(canvas.current!).then(() => {
      nv.canvas!.parentElement!.style.backgroundColor = ''  // NiiVue paints the parent black
      nv.setSliceType(nv.sliceTypeMultiplanar)
      nv.onLocationChange = (d) => {
        const { mm, values } = d as NiiVueLocation
        const bgv = values.find((v) => v.name === `${bgRef.current}.nii`)
        const mask = values.find((v) => v.name.startsWith('mask-'))
        setLoc({ mm: Array.from(mm).slice(0, 3), value: bgv?.value, inMask: mask ? mask.value > 0 : undefined })
      }
      nv.onDrawingChanged = () => updateLive()
      nv.onIntensityChange = () => { showWl(); setPresets((p) => ({ ...p, [bgRef.current]: '' })) }
      observer = new ResizeObserver(() => { if (nv.volumes.length) layout(nv, maxRef.current) })
      observer.observe(nv.canvas!)
    })
    return () => { observer?.disconnect(); nvRef.current = null; cache.current = {}; maskRef.current = null; compareRef.current = null }
  }, [layout, updateLive, showWl])

  useEffect(() => {
    maxRef.current = maxPanel
    const nv = nvRef.current
    if (nv?.volumes.length) layout(nv, maxPanel)
  }, [maxPanel, layout])

  useEffect(() => { positioned.current = false }, [caseId])
  useEffect(() => { try { localStorage.setItem('viewer-showMask', showMask ? '1' : '0') } catch { /* not persisted */ } }, [showMask])

  // Load the background and the mask whenever the selection changes.
  useEffect(() => {
    let cancelled = false
    const nv = nvRef.current
    if (!nv) return
    ;(async () => {
      setStatus(t('loading'))
      try {
        cache.current[bg] ??= await loadImage(`/cases/${caseId}/volumes/${bg}/file`, `${bg}.nii`, 'gray')
        if (maskId && maskRef.current?.name !== `mask-${maskId}.nii`) {
          maskRef.current = await loadImage(`/masks/${maskId}/file`, `mask-${maskId}.nii`, 'red', opacity)
          slicesRef.current = axialSlices(maskRef.current.img as ArrayLike<number>, maskRef.current.hdr!.dims.slice(1, 4))
          setLesionInfo({ index: -1, count: slicesRef.current.length })
          const m = maskRef.current, hdr = m.hdr!, px = hdr.pixDims
          // Midline from DWI like the server; ADC shares its grid, FLAIR does not (length check).
          const brain = [cache.current.dwi, cache.current[bg]].find((v) => v && v.img!.length === m.img!.length)
          const mid = brain ? midlineX(brain.img as ArrayLike<number>, hdr.dims.slice(1, 4), hdr.affine) : null
          setLesions(splitLesions(m.img as ArrayLike<number>, hdr.dims.slice(1, 4), hdr.affine, Math.abs(px[1] * px[2] * px[3]) / 1000, mid))
          setActiveLesion(-1)
          setAllLesions(false)
        }
        if (!maskId) { maskRef.current = null; slicesRef.current = []; setLesionInfo({ index: -1, count: 0 }); setLesions([]) }
        if (!compareId) compareRef.current = null
        else if (compareRef.current?.name !== `compare-${maskId}-${compareId}.nii`) {
          const other = await loadImage(`/masks/${compareId}/file`, `compare-${maskId}-${compareId}.nii`, 'green', opacity)
          if (cancelled) return
          setAgree(maskRef.current ? agreement(maskRef.current, other) : null)
          compareRef.current = other
        }
        if (cancelled) return
        if (!compareId) setAgree(null)
        nv.volumes = [cache.current[bg]!, ...[maskRef.current, compareRef.current].filter((v) => v !== null)]
        nv.setVolume(cache.current[bg]!, 0)
        layout(nv, maxRef.current)
        showWl()
        // Position once per case, when its first mask has loaded (an empty one counts: later versions never jump);
        // no mask yet (AI not run) keeps waiting. Lesion: the largest axial slice; empty: NiiVue's middle slice.
        const first = maskId && !positioned.current ? largestSlice(slicesRef.current) : -1
        if (maskId) positioned.current = true
        if (first >= 0) {
          goTo(nv, voxelMm(maskRef.current!, slicesRef.current[first]))
          setLesionInfo({ index: first, count: slicesRef.current.length })
        } else nv.createOnLocationChange()  // show where the crosshair already is (middle slice on first open)
        setStatus('')
      } catch (e) {
        if (!cancelled) setStatus(String((e as Error).message ?? e))
      }
    })()
    return () => { cancelled = true }
  }, [caseId, bg, maskId, compareId, layout])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const nv = nvRef.current
    if (!nv) return
    for (const overlay of [maskRef.current, compareRef.current]) {
      // While editing, the drawing layer shows the mask; the overlay copy would double it.
      // While comparing, the label map shows both masks.
      const hidden = !showMask || editing || (overlay === maskRef.current && !!agree)
      if (overlay && nv.volumes.includes(overlay)) nv.setOpacity(nv.volumes.indexOf(overlay), hidden ? 0 : opacity)
    }
  }, [showMask, opacity, lesionInfo.count, bg, editing, agree])

  // Editing starts once the DWI background is loaded: the drawing must share the mask's (DWI) grid.
  useEffect(() => {
    const nv = nvRef.current
    if (!editing || !nv || bg !== 'dwi' || status || !base || maskRef.current?.name !== `mask-${base.id}.nii` || nv.drawBitmap) return
    if (!nv.loadDrawing(maskRef.current)) { setEditing(false); setBase(null); setEditError(t('errEdit')); return }
    baseBitmap.current = (nv.drawBitmap as Uint8Array | null)?.slice() ?? null  // TS narrowed it to null by the guard above
    nv.setDrawingEnabled(true)
    updateLive()
  }, [editing, bg, status, base, updateLive, t])

  useEffect(() => {
    const nv = nvRef.current
    if (!nv || !editing) return
    nv.setPenValue(tool === 'erase' ? 0 : 1, false)
    nv.opts.penSize = pen
  }, [tool, pen, editing, liveMl === null])  // eslint-disable-line react-hooks/exhaustive-deps

  // Left button follows the chosen mode (the pen while editing); right always windows, middle always pans.
  useEffect(() => {
    nvRef.current?.setMouseEventConfig({
      leftButton: { primary: editing ? DRAG_MODE.crosshair : DRAG_MODE[mouse] },
      rightButton: DRAG_MODE.windowing,
      centerButton: DRAG_MODE.pan,
    })
  }, [mouse, editing])

  function applyPreset(p: Preset) {
    const nv = nvRef.current, v = cache.current[bg]
    if (!nv || !v || !p) return
    const r = p === 'auto' ? { min: v.robust_min!, max: v.robust_max! }
      : percentileRange(v.img as ArrayLike<number>, ...PRESETS[p], v.hdr!.scl_slope, v.hdr!.scl_inter)
    if (!r || !(r.max > r.min)) return
    v.cal_min = r.min
    v.cal_max = r.max
    nv.updateGLVolume()
    showWl()
    setPresets((x) => ({ ...x, [bg]: p }))
  }

  function zoom(factor: number) {
    const nv = nvRef.current
    if (!nv) return
    const [x, y, z, k] = nv.scene.pan2Dxyzmm
    nv.setPan2Dxyzmm([x, y, z, Math.min(8, Math.max(0.5, k * factor))])
  }

  function resetView() {
    nvRef.current?.setPan2Dxyzmm([0, 0, 0, 1])
    applyPreset('auto')
    setMouse('crosshair')
  }

  const stopEditing = useCallback(() => {
    const nv = nvRef.current
    if (nv) { nv.setDrawingEnabled(false); nv.closeDrawing() }
    setEditing(false)
    setLiveMl(null)
    setNote('')
    setDirty(false)
    setBase(null)
    baseBitmap.current = null
  }, [])

  // Never end a session on the page's behalf (that silently dropped unsaved edits); saving is blocked instead.
  const saveBlocked = editing && (!editable || !base || maskId !== base.id)

  const editState: EditState = !editing ? 'idle' : saving ? 'saving' : dirty ? 'dirty' : 'editing'
  useEffect(() => { onEditStateChange?.(editState) }, [editState, onEditStateChange])

  // Warn before the page goes away with unsaved changes: reload, close, typed URL, and links inside the app.
  useEffect(() => {
    if (editState !== 'dirty' && editState !== 'saving') return
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const link = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]')
      if (a && !window.confirm(t('discardEdits'))) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', link, true)
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', link, true) }
  }, [editState, t])

  function startEditing() {
    if (!maskId) return
    setEditError('')
    setBase({ id: maskId, label: maskLabel ?? '' })
    setBg('dwi')
    setEditing(true)
  }

  function cancelEditing() {
    if (dirty && !window.confirm(t('discardEdits'))) return
    stopEditing()
  }

  function report() {
    const nv = nvRef.current
    if (!nv?.canvas) return
    nv.drawScene()  // WebGL clears its buffer after each frame: draw and read in the same tick
    const out = document.createElement('canvas')
    out.width = nv.canvas.width
    out.height = nv.canvas.height
    const g = out.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, out.width, out.height)
    g.drawImage(nv.canvas, 0, 0)
    onReport?.(out.toDataURL('image/png'), radiological)
  }

  async function saveEdit() {
    const nv = nvRef.current
    if (!nv || saveBlocked || !base) return
    setSaving(true)
    setEditError('')
    try {
      const bytes = await nv.saveImage({ filename: '', isSaveDrawing: true, volumeByIndex: 0 })
      if (!(bytes instanceof Uint8Array)) throw new Error(t('errEdit'))
      const body = new FormData()
      body.append('file', new Blob([bytes as BlobPart]), 'edited.nii')
      // The API keeps no link to the source version, so the note records it.
      const from = base.label ? t('editFrom', { v: base.label }) : ''
      const text = [note.trim(), from].filter(Boolean).join(' · ')
      if (text) body.append('note', text.slice(0, 1000))
      await api(`/cases/${caseId}/masks`, { method: 'POST', body })
      stopEditing()
      onEditSaved?.()
    } catch (e) {
      setEditError(e instanceof ApiError ? e.message : String((e as Error).message ?? e))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => { nvRef.current?.setRadiologicalConvention(radiological) }, [radiological])

  const jumpLesion = useCallback((step: 1 | -1) => {
    const nv = nvRef.current, mask = maskRef.current, slices = slicesRef.current
    if (!nv || !mask || !slices.length) return
    setLesionInfo((s) => {
      const index = (s.index + step + slices.length) % slices.length
      goTo(nv, voxelMm(mask, slices[index]))
      return { ...s, index }
    })
  }, [goTo])

  function onKey(e: React.KeyboardEvent) {
    const nv = nvRef.current
    if (!nv) return
    if (editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); nv.drawUndo(); updateLive(); return }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const keys: Record<string, () => void> = {
      ...(editing ? {
        e: () => setTool((x) => (x === 'draw' ? 'erase' : 'draw')),
        '[': () => setPen((x) => Math.max(1, x - 1)),
        ']': () => setPen((x) => Math.min(10, x + 1)),
      } : {}),
      ArrowUp: () => nv.moveCrosshairInVox(0, 0, 1),
      ArrowDown: () => nv.moveCrosshairInVox(0, 0, -1),
      n: () => jumpLesion(1),
      p: () => jumpLesion(-1),
      m: () => setShowMask((v) => !v),
      r: () => resetView(),
      '+': () => zoom(1.25),
      '=': () => zoom(1.25),
      '-': () => zoom(0.8),
      Escape: () => setMaxPanel(null),
      '0': () => setMaxPanel(null),
      '1': () => setMaxPanel('coronal'),
      '2': () => setMaxPanel('sagittal'),
      '3': () => setMaxPanel('axial'),
      '4': () => setMaxPanel('render'),
    }
    const fn = keys[e.key] ?? keys[e.key.toLowerCase()]
    if (fn) { e.preventDefault(); fn() }
  }

  // ADC can be stored in mm²/s (~0.0008), so round to significant digits, not decimals.
  const sig = (x: number) => x.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { maximumSignificantDigits: 3 })
  const num = (x: number, digits = 2) => x.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { maximumFractionDigits: digits })

  return (
    <div className="viewer-wrap">
      <div className="viewer-tools" role="toolbar" aria-label={t('viewerTools')}>
        <div className="seg" role="radiogroup" aria-label={t('background')}>
          {(['dwi', 'adc', 'flair'] as Modality[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={bg === m} disabled={!modalities.includes(m) || editing} onClick={() => setBg(m)}>
              {m.toUpperCase()}
            </button>
          ))}
        </div>
        {maskId && (
          <>
            <label className="check"><input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> {t('showMask')}</label>
            <label className="inline">{t('opacity')}
              <input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
            </label>
            <div className="lesion-nav">
              <button type="button" className="btn-small" onClick={() => jumpLesion(-1)} disabled={!lesionInfo.count} title="P">‹</button>
              <span className="small">{t('lesionSlices', { i: lesionInfo.index + 1 || '–', n: lesionInfo.count })}</span>
              <button type="button" className="btn-small" onClick={() => jumpLesion(1)} disabled={!lesionInfo.count} title="N">›</button>
            </div>
          </>
        )}
        <button type="button" className="btn-small" aria-pressed={radiological} title={t('radiological')} aria-label={t('radiological')}
          onClick={() => setRadiological((v) => !v)}>L⇄R</button>
        {maskId && !editing && (
          <button type="button" className="btn-small" onClick={startEditing} disabled={!editable} title={editable ? '' : t('editLocked')}>{t('editStart')}</button>
        )}
        {maskId && onReport && !editing && <button type="button" className="btn-small" onClick={report} disabled={!!status}>{t('exportPdf')}</button>}
      </div>

      <div className="viewer-tools wl-bar" role="toolbar" aria-label={t('wlTools')}>
        <div className="seg" role="radiogroup" aria-label={t('leftMouse')}>
          {(['crosshair', 'windowing', 'pan'] as Mouse[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={!editing && mouse === m} disabled={editing} onClick={() => setMouse(m)}>
              {t(`mouse_${m}` as Key)}
            </button>
          ))}
        </div>
        <label className="inline">{t('wlPreset')}
          <select value={presets[bg] ?? 'auto'} onChange={(e) => applyPreset(e.target.value as Preset)} disabled={!!status}>
            <option value="auto">{t('wl_auto')}</option>
            <option value="bright">{t('wl_bright')}</option>
            <option value="dark">{t('wl_dark')}</option>
            {presets[bg] === '' && <option value="">{t('wl_custom')}</option>}
          </select>
        </label>
        {wl && <span className="small wl-readout">W {sig(wl.w)} · L {sig(wl.l)}</span>}
        <div className="seg" role="group" aria-label={t('zoom')}>
          <button type="button" onClick={() => zoom(0.8)} aria-label={t('zoomOut')} title="−">−</button>
          <button type="button" onClick={() => zoom(1.25)} aria-label={t('zoomIn')} title="+">+</button>
        </div>
        <button type="button" className="btn-small" onClick={resetView} title="R">{t('resetView')}</button>
      </div>

      {editing && (
        <div className="edit-bar" role="toolbar" aria-label={t('editStart')}>
          <div className="seg" role="radiogroup" aria-label={t('editTool')}>
            <button type="button" role="radio" aria-checked={tool === 'draw'} onClick={() => setTool('draw')}>{t('toolDraw')}</button>
            <button type="button" role="radio" aria-checked={tool === 'erase'} onClick={() => setTool('erase')}>{t('toolErase')}</button>
          </div>
          <label className="inline">{t('penSize')} {pen}
            <input type="range" min={1} max={10} value={pen} onChange={(e) => setPen(Number(e.target.value))} />
          </label>
          <button type="button" className="btn-small" onClick={() => { nvRef.current?.drawUndo(); updateLive() }}>{t('undo')}</button>
          <strong className="live">{liveMl === null ? t('loading') : t('editLive', { v: num(liveMl) })}</strong>
          {base?.label && <span className="small">{t('editFrom', { v: base.label })}</span>}
          {dirty && <span className="dirty small">{t('unsaved')}</span>}
          <input className="edit-note" placeholder={t('editNote')} aria-label={t('editNote')} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn-primary" onClick={saveEdit} disabled={saving || liveMl === null || saveBlocked}>{saving ? t('saving') : t('saveEdit')}</button>
          <button type="button" className="btn-small" onClick={cancelEditing} disabled={saving}>{t('cancel')}</button>
        </div>
      )}
      {agree && !editing && (
        <p className="compare-legend small" role="status">
          <span className="sw a" /> {t('onlyShown')} {num(agree.onlyA)} mL
          <span className="sw b" /> {t('onlyCompared')} {num(agree.onlyB)} mL
          <span className="sw ab" /> {t('inBoth')} {num(agree.both)} mL
          <strong>{t('agreementDice', { d: num(agree.dice, 3) })}</strong>
        </p>
      )}
      {saveBlocked && <p className="form-error" role="alert">{t('editBlocked')}</p>}
      {editError && <p className="form-error" role="alert">{editError}</p>}

      <div className="vw" tabIndex={0} onKeyDown={onKey} aria-label={t('viewerHelp')}>
        <div className={`vw-cells ${maxPanel ? 'single' : ''}`} aria-hidden="true">
          {(maxPanel ? [maxPanel] : PANELS).map((p) => (
            <div key={p} className={`vw-cell ${p}`}><span>{t(`panel_${p}` as Key)}</span></div>
          ))}
        </div>
        <canvas ref={canvas} />
        <div className={`vw-cells vw-max ${maxPanel ? 'single' : ''}`} role="group" aria-label={t('maximize')}>
          {(maxPanel ? [maxPanel] : PANELS).map((p) => (
            <div key={p} className="vw-cell-hit">
              <button type="button" className="btn-max" onClick={() => setMaxPanel(maxPanel ? null : p)}
                aria-label={maxPanel ? t('restore') : `${t('maximize')}: ${t(`panel_${p}` as Key)}`}>
                {maxPanel ? '⤡' : '⤢'}
              </button>
            </div>
          ))}
        </div>
        {status && <div className="vw-status" role="status">{status}</div>}
        {maskId && !showMask && <div className="vw-hidden" role="status">{t('maskHidden')}</div>}
        {loc && (
          <div className="vw-loc">
            {t('locMm')} {loc.mm.map((v) => num(v, 1)).join(', ')}
            {loc.value !== undefined && ` · ${bg.toUpperCase()} ${sig(loc.value)}`}
            {loc.inMask !== undefined && ` · ${t('locMask')}: ${t(loc.inMask ? 'yes' : 'no')}`}
          </div>
        )}
      </div>
      <p className="muted small">{t(editing ? 'editHelp' : 'viewerHelp')}</p>

      {maskId && !editing && lesions.length > 0 && (
        <section className="lesion-list" aria-label={t('lesionList')}>
          <h3>{t('lesionList')} ({lesions.length})</h3>
          {lesionCount !== undefined && lesionCount !== lesions.length && (
            <p className="form-error small" role="status">{t('lesionMismatch', { a: lesions.length, b: lesionCount })}</p>
          )}
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>{t('volume')}</th><th>{t('hemisphere')}</th><th /></tr></thead>
              <tbody>
                {(allLesions ? lesions : lesions.slice(0, 10)).map((l, i) => (
                  <tr key={i} className={i === activeLesion ? 'active' : ''}>
                    <td>{i + 1}</td>
                    <td>{num(l.ml, 3)} mL</td>
                    <td>{l.side ? t(`hemi_${l.side}` as Key) : '–'}</td>
                    <td className="row-actions">
                      <button type="button" className="btn-small" aria-pressed={i === activeLesion}
                        onClick={() => { const nv = nvRef.current; if (nv) { goTo(nv, l.mm); setActiveLesion(i) } }}>
                        {t('lesionGo')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lesions.length > 10 && (
            <button type="button" className="btn-small" onClick={() => setAllLesions((v) => !v)}>
              {allLesions ? t('showLess') : t('showMore', { n: lesions.length - 10 })}
            </button>
          )}
        </section>
      )}
    </div>
  )
}
