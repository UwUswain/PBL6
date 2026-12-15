import { DRAG_MODE, Niivue, NVImage, SHOW_RENDER, type NiiVueLocation } from '@niivue/niivue'
import { useCallback, useEffect, useRef, useState } from 'react'

import { api, ApiError } from '../lib/api'
import { loadImage } from '../lib/nifti'
import { useI18n, type Key } from '../lib/i18n'
import { axialSlices, largestSlice, midlineX, splitLesions, type Lesion } from '../lib/lesions'
import { toWL } from '../lib/windowing'

export type Modality = 'dwi' | 'adc' | 'flair'
/** idle: not editing; editing: open, nothing changed; dirty: unsaved changes; saving: upload in flight. */
export type EditState = 'idle' | 'editing' | 'dirty' | 'saving'
type Panel = 'coronal' | 'sagittal' | 'axial' | 'render'
/** mpr: axial large on the left, coronal and sagittal stacked on the right; quad: four equal panels with 3D. */
type Grid = 'mpr' | 'quad'
const PANELS: Record<Grid, Panel[]> = { mpr: ['axial', 'coronal', 'sagittal'], quad: ['coronal', 'sagittal', 'axial', 'render'] }
// Must match .vw-cells in index.css: gap between cells, header strip, inner padding (px); MPR columns are 2fr 1fr.
const GAP = 10, HEAD = 31, PAD = 6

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

type Cell = [number, number, number, number, Panel]  // x, y, width, height (px), panel
/** Panel boxes of a layout on a W x H canvas; must match .vw-cells in index.css (MPR columns 2fr 1fr). */
function cells(W: number, H: number, grid: Grid, max: Panel | null): Cell[] {
  const hw = (W - GAP) / 2, hh = (H - GAP) / 2, aw = ((W - GAP) * 2) / 3
  return max ? [[0, 0, W, H, max]]
    : grid === 'quad' ? [[0, 0, hw, hh, 'coronal'], [hw + GAP, 0, hw, hh, 'sagittal'], [0, hh + GAP, hw, hh, 'axial'], [hw + GAP, hh + GAP, hw, hh, 'render']]
      : [[0, 0, aw, H, 'axial'], [aw + GAP, 0, W - GAP - aw, hh, 'coronal'], [aw + GAP, hh + GAP, W - GAP - aw, hh, 'sagittal']]
}
// Display axes (ortho mm: 0 = x, 1 = y, 2 = z) shown across and up each 2D panel.
const AXES: Partial<Record<Panel, [number, number]>> = { axial: [0, 1], coronal: [0, 2], sagittal: [1, 2] }

/**
 * Zoom and pan (NiiVue pan2Dxyzmm) that fill the 2D panels with the brain without cropping it.
 * Brain = voxels of `brain` above 10% of its auto range; its box goes voxel -> world mm (affine) -> NiiVue's display
 * ("ortho") mm of `view`. NiiVue 0.69 zooms about the origin, so the pan re-centres the box: visible centre = (c - pan) / k.
 */
function brainFit(brain: NVImage, view: NVImage, W: number, H: number): [number, number, number, number] {
  const hdr = brain.hdr!, [nx, ny, nz] = hdr.dims.slice(1, 4), img = brain.img as ArrayLike<number>
  const thr = (brain.robust_min! + 0.1 * (brain.robust_max! - brain.robust_min!) - (hdr.scl_inter || 0)) / (hdr.scl_slope || 1)
  const lo = [nx, ny, nz], hi = [-1, -1, -1]
  for (let k = 0, n = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, n++) {
    if (!(img[n] > thr)) continue
    if (i < lo[0]) lo[0] = i; if (i > hi[0]) hi[0] = i
    if (j < lo[1]) lo[1] = j; if (j > hi[1]) hi[1] = j
    if (k < lo[2]) lo[2] = k; if (k > hi[2]) hi[2] = k
  }
  const eMin = view.extentsMinOrtho, eMax = view.extentsMaxOrtho
  if (hi[0] < 0 || !eMin || !eMax) return [0, 0, 0, 1]
  const M = view.mm2ortho ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]  // column-major mat4
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  for (let c = 0; c < 8; c++) {
    const v = [0, 1, 2].map((a) => ((c >> a) & 1 ? hi[a] + 0.5 : lo[a] - 0.5))  // voxel box corners
    const mm = hdr.affine.slice(0, 3).map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2] + r[3])
    for (let r = 0; r < 3; r++) {
      const o = M[r] * mm[0] + M[4 + r] * mm[1] + M[8 + r] * mm[2] + M[12 + r]
      mn[r] = Math.min(mn[r], o); mx[r] = Math.max(mx[r], o)
    }
  }
  // Each panel shows its two axes scaled by s = min(w / fov_a, h / fov_b) (NiiVue keeps the aspect); zoom k must keep the
  // brain box inside every 2D panel of both layouts, since switching layout keeps the zoom. 5% margin, k in [1, 3].
  let k = 3
  for (const [, , cw, ch, p] of [...cells(W, H, 'mpr', null), ...cells(W, H, 'quad', null)]) {
    const ax = AXES[p]
    if (!ax) continue
    const [a, b] = ax, w = cw - 2 * PAD, h = ch - HEAD - PAD
    const s = Math.min(w / (eMax[a] - eMin[a]), h / (eMax[b] - eMin[b]))
    k = Math.min(k, (0.95 * w) / (s * (mx[a] - mn[a])), (0.95 * h) / (s * (mx[b] - mn[b])))
  }
  k = Math.max(1, k)
  const [x, y, z] = [0, 1, 2].map((a) => (eMin[a] + eMax[a]) / 2 - (k * (mn[a] + mx[a])) / 2)
  return [x, y, z, k]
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
  const host = useRef<HTMLDivElement>(null)
  const fitted = useRef(false)  // brain-fit zoom applied for this case
  const [full, setFull] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const nvRef = useRef<Niivue | null>(null)
  const cache = useRef<Partial<Record<Modality, NVImage>>>({})
  const maskRef = useRef<NVImage | null>(null)
  const compareRef = useRef<NVImage | null>(null)
  const slicesRef = useRef<[number, number, number, number][]>([])
  const positioned = useRef(false)  // the opening slice is chosen once per case, never on version or layout changes
  const maxRef = useRef<Panel | null>(null)
  const [grid, setGrid] = useState<Grid>('mpr')  // temporary default until the DWI | ADC layout (phase C)
  const gridRef = useRef(grid)
  gridRef.current = grid
  const [help, setHelp] = useState(false)
  const [bg, setBg] = useState<Modality>(modalities.includes('dwi') ? 'dwi' : modalities[0])
  const bgRef = useRef(bg)
  bgRef.current = bg
  const [showMask, setShowMask] = useState(() => { try { return localStorage.getItem('viewer-showMask') !== '0' } catch { return true } })
  const [opacity, setOpacity] = useState(0.5)
  const [maxPanel, setMaxPanel] = useState<Panel | null>(null)
  const [radiological, setRadiological] = useState(true)  // screen left = patient right, as in reading rooms
  const [loc, setLoc] = useState<{ mm: number[]; values: [Modality, number][]; inMask?: boolean } | null>(null)
  const [status, setStatus] = useState<string>('')
  const [lesionInfo, setLesionInfo] = useState({ index: -1, count: 0 })
  const [agree, setAgree] = useState<Agreement | null>(null)
  const [lesions, setLesions] = useState<Lesion[]>([])
  const [activeLesion, setActiveLesion] = useState(-1)
  const [allLesions, setAllLesions] = useState(false)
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

  // One NiiVue instance for every layout: switching only moves panels, so crosshair, version, mask, W/L and drawing stay.
  const layout = useCallback((nv: Niivue, max: Panel | null) => {
    const W = nv.canvas!.clientWidth || 1, H = nv.canvas!.clientHeight || 1
    const type = { coronal: nv.sliceTypeCoronal, sagittal: nv.sliceTypeSagittal, axial: nv.sliceTypeAxial, render: nv.sliceTypeRender }
    nv.setCustomLayout(cells(W, H, gridRef.current, max).map(([x, y, w, h, p]) => ({
      sliceType: type[p],
      position: [(x + PAD) / W, (y + HEAD) / H, (w - 2 * PAD) / W, (h - HEAD - PAD) / H],
    })))
  }, [])

  const showWl = useCallback(() => {
    const v = nvRef.current?.volumes[0]
    setWl(v ? toWL({ min: v.cal_min!, max: v.cal_max! }) : null)
  }, [])

  // Brain box from DWI (FLAIR's own grid gets its own fit through its display space).
  const fitBrain = useCallback((nv: Niivue) => {
    const view = nv.volumes[0]
    if (view) nv.setPan2Dxyzmm(brainFit(cache.current.dwi ?? view, view, nv.canvas!.clientWidth || 1, nv.canvas!.clientHeight || 1))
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
    // A fresh canvas per mount: a canvas whose WebGL context was released cannot be used again (StrictMode remounts).
    const canvas = host.current!.appendChild(document.createElement('canvas'))
    nv.attachToCanvas(canvas).then(() => {
      nv.canvas!.parentElement!.style.backgroundColor = ''  // NiiVue paints the parent black
      nv.setSliceType(nv.sliceTypeMultiplanar)
      nv.onLocationChange = (d) => {
        const { mm, values } = d as NiiVueLocation
        // Every sequence in the scene (the background plus hidden DWI/ADC companions), at the same physical point.
        const seq = (['dwi', 'adc', 'flair'] as Modality[]).flatMap((m) => {
          const v = values.find((x) => x.name === `${m}.nii`)
          return v ? [[m, v.value] as [Modality, number]] : []
        })
        const mask = values.find((v) => v.name.startsWith('mask-'))
        setLoc({ mm: Array.from(mm).slice(0, 3), values: seq, inMask: mask ? mask.value > 0 : undefined })
      }
      nv.onDrawingChanged = () => updateLive()
      nv.onIntensityChange = () => showWl()
      nv.onMouseUp = () => showWl()  // DRAG_MODE.windowing changes cal_min/max without firing onIntensityChange
      // NiiVue 0.69 windowing moves cal_min/max 2 intensity units per pixel and forces width >= 1: fine for DWI/FLAIR
      // (hundreds to thousands), but ADC in mm²/s spans ~0.005, so one pixel blew it to W = 1. Same gesture and
      // directions, step scaled to each image's own auto range (as Cornerstone3D does). Display only: data untouched.
      nv.windowingHandler = (x, y, volIdx = 0) => {
        const v = nv.volumes[volIdx], ui = nv.uiData
        if (!v) return
        const span = v.global_max! - v.global_min!
        const step = (v.robust_max! - v.robust_min! || span || 1) / 512  // per pixel: 256 px right doubles the width
        const w = Math.min(Math.max(v.cal_max! - v.cal_min! + 2 * (x - ui.windowX) * step, step), 2 * span || Infinity)
        const l = Math.min(Math.max((v.cal_max! + v.cal_min!) / 2 - (y - ui.windowY) * step, v.global_min!), v.global_max!)
        v.cal_min = l - w / 2
        v.cal_max = l + w / 2
        nv.refreshLayers(v, 0)
        ui.windowX = x
        ui.windowY = y
        showWl()
      }
      observer = new ResizeObserver(() => { if (nv.volumes.length) layout(nv, maxRef.current) })
      observer.observe(nv.canvas!)
    })
    return () => {
      observer?.disconnect()
      nv.cleanup()  // listeners and observers only; the context is released below
      nv.gl?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
      nvRef.current = null; cache.current = {}; maskRef.current = null; compareRef.current = null
    }
  }, [layout, updateLive, showWl])

  useEffect(() => {
    maxRef.current = maxPanel
    const nv = nvRef.current
    if (nv?.volumes.length) layout(nv, maxPanel)
  }, [maxPanel, grid, layout])

  useEffect(() => { positioned.current = false; fitted.current = false }, [caseId])
  useEffect(() => { try { localStorage.setItem('viewer-showMask', showMask ? '1' : '0') } catch { /* not persisted */ } }, [showMask])

  // Load the background and the mask whenever the selection changes.
  useEffect(() => {
    let cancelled = false
    const nv = nvRef.current
    if (!nv) return
    ;(async () => {
      setStatus(t('loading'))
      try {
        // DWI and ADC share a grid (checked at upload); the one not shown rides along invisibly for the probe values.
        const scene = [bg, ...(['dwi', 'adc'] as Modality[]).filter((m) => m !== bg && modalities.includes(m))]
        for (const m of scene) cache.current[m] ??= await loadImage(`/cases/${caseId}/volumes/${m}/file`, `${m}.nii`, 'gray')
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
        const images = scene.map((m) => cache.current[m]!)
        // Another background on another grid (FLAIR): NiiVue keeps the crosshair as a fraction of the background,
        // which would move it anatomically. Keep its world mm instead, and refit the zoom to the new display space.
        const prev = nv.volumes[0]
        const regrid = !!prev && prev !== images[0] && JSON.stringify([prev.extentsMinOrtho, prev.extentsMaxOrtho]) !== JSON.stringify([images[0].extentsMinOrtho, images[0].extentsMaxOrtho])
        const keepMm = regrid ? nv.frac2mm(nv.scene.crosshairPos, 0, true) : null
        images.forEach((v, i) => { v.opacity = i ? 0 : 1 })  // cached images switch roles between background and companion
        nv.volumes = [...images, ...[maskRef.current, compareRef.current].filter((v) => v !== null)]
        nv.setVolume(images[0], 0)
        layout(nv, maxRef.current)
        showWl()
        if (!fitted.current || regrid) { fitBrain(nv); fitted.current = true }
        if (keepMm) goTo(nv, Array.from(keepMm).slice(0, 3))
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

  // No mouse modes: left = crosshair (the pen while editing), right or Ctrl+left = W/L, middle or Shift+left = pan.
  // Modifiers are off while editing so a held key never turns a pen stroke into something else.
  useEffect(() => {
    nvRef.current?.setMouseEventConfig({
      leftButton: editing ? { primary: DRAG_MODE.crosshair } : { primary: DRAG_MODE.crosshair, withCtrl: DRAG_MODE.windowing, withShift: DRAG_MODE.pan },
      rightButton: DRAG_MODE.windowing,
      centerButton: DRAG_MODE.pan,
    })
  }, [editing])

  /** Auto W/L (NiiVue's robust range) for the given images; each sequence keeps its own W/L. */
  function autoWl(images: (NVImage | undefined)[]) {
    const nv = nvRef.current
    if (!nv) return
    for (const v of images) if (v && v.robust_max! > v.robust_min!) { v.cal_min = v.robust_min!; v.cal_max = v.robust_max! }
    nv.updateGLVolume()
    showWl()
  }

  function zoom(factor: number) {
    const nv = nvRef.current
    if (!nv) return
    const v = nv.volumes[0], p = nv.scene.pan2Dxyzmm, k = p[3], k2 = Math.min(8, Math.max(0.5, k * factor))
    if (!v?.extentsMinOrtho || !v.extentsMaxOrtho) return
    // Keep the visible centre (c - pan) / zoom: NiiVue zooms about the origin, which would slide the brain away.
    const c = [0, 1, 2].map((a) => (v.extentsMinOrtho![a] + v.extentsMaxOrtho![a]) / 2)
    nv.setPan2Dxyzmm([...[0, 1, 2].map((a) => c[a] - (k2 * (c[a] - p[a])) / k), k2] as [number, number, number, number])
  }

  // Reset: zoom/pan (brain fit) and every sequence's W/L back to default; the crosshair (anatomical position) and version stay.
  function resetView() {
    const nv = nvRef.current
    if (nv) fitBrain(nv)
    autoWl(Object.values(cache.current))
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

  // Fullscreen moves the same element, so tools, state and unsaved drawing all stay.
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === wrap.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
    else wrap.current?.requestFullscreen().catch(() => undefined)
  }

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
      '?': () => setHelp((v) => !v),
      Escape: () => { if (document.fullscreenElement) return; setHelp(false); setMaxPanel(null) },  // in fullscreen Esc only exits it
      f: () => toggleFull(),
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
    <div className="viewer-wrap" ref={wrap}>
      <div className="viewer-head">
        <h2>{t('viewerTitle')}</h2>
        {maskId && !editing && (
          <button type="button" className="btn-small" onClick={startEditing} disabled={!editable} title={editable ? t('editStartTip') : t('editLocked')}>{t('editStart')}</button>
        )}
        {maskId && onReport && !editing && <button type="button" className="btn-small" onClick={report} disabled={!!status} title={t('exportPdfTip')}>{t('exportPdf')}</button>}
      </div>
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
            <label className="check" title={t('showMaskTip')}><input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> {t('showMask')}</label>
            <label className="inline" title={t('opacityTip')}>{t('opacity')}
              <input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
            </label>
            <div className="lesion-nav">
              <button type="button" className="btn-small" onClick={() => jumpLesion(-1)} disabled={!lesionInfo.count} title={t('lesionPrevTip')} aria-label={t('lesionPrevTip')}>‹</button>
              <span className="small">{t('lesionSlices', { i: lesionInfo.index + 1 || '–', n: lesionInfo.count })}</span>
              <button type="button" className="btn-small" onClick={() => jumpLesion(1)} disabled={!lesionInfo.count} title={t('lesionNextTip')} aria-label={t('lesionNextTip')}>›</button>
            </div>
          </>
        )}
      </div>

      <div className="viewer-tools wl-bar" role="toolbar" aria-label={t('wlTools')}>
        <button type="button" className="btn-small" onClick={() => autoWl([cache.current[bg]])} disabled={!!status} title={t('autoWlTip')}>{t('autoWl')}</button>
        {wl && <span className="small wl-readout" title={t('wlReadoutTip')}>W {sig(wl.w)} · L {sig(wl.l)}</span>}
        <div className="seg" role="group" aria-label={t('zoom')}>
          <button type="button" onClick={() => zoom(0.8)} aria-label={t('zoomOut')} title={`${t('zoomOut')} (−)`}>−</button>
          <button type="button" onClick={() => zoom(1.25)} aria-label={t('zoomIn')} title={`${t('zoomIn')} (+)`}>+</button>
        </div>
        <button type="button" className="btn-small" onClick={resetView} title={t('resetTip')}>{t('resetView')}</button>
        <button type="button" className="btn-small" aria-pressed={radiological} title={t('radiological')} aria-label={t('radiological')}
          onClick={() => setRadiological((v) => !v)}>L⇄R</button>
        <label className="inline" title={t('gridTip')}>{t('grid')}
          <select value={grid} onChange={(e) => { setGrid(e.target.value as Grid); setMaxPanel(null) }}>
            <option value="mpr">{t('grid_mpr')}</option>
            <option value="quad">{t('grid_quad')}</option>
          </select>
        </label>
        <button type="button" className="btn-small" aria-pressed={full} onClick={toggleFull} title={t(full ? 'fullExitTip' : 'fullTip')} aria-label={t(full ? 'fullExitTip' : 'fullTip')}>⛶</button>
        <button type="button" className="btn-small" aria-expanded={help} aria-controls="viewer-help" onClick={() => setHelp((v) => !v)} title={t('helpTip')} aria-label={t('helpTip')}>?</button>
      </div>
      {help && (
        <div id="viewer-help" className="viewer-help" role="region" aria-label={t('helpTip')}>
          <ul>{t('helpKeys').split('\n').map((line) => <li key={line}>{line}</li>)}</ul>
          <button type="button" className="btn-small" onClick={() => setHelp(false)}>{t('close')}</button>
        </div>
      )}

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
        <div className={`vw-cells ${maxPanel ? 'single' : grid}`} aria-hidden="true">
          {(maxPanel ? [maxPanel] : PANELS[grid]).map((p) => (
            <div key={p} className={`vw-cell ${p}`}><span>{t(`panel_${p}` as Key)}</span></div>
          ))}
        </div>
        <div ref={host} className="vw-host" />
        <div className={`vw-cells vw-max ${maxPanel ? 'single' : grid}`} role="group" aria-label={t('maximize')}>
          {(maxPanel ? [maxPanel] : PANELS[grid]).map((p) => (
            <div key={p} className={`vw-cell-hit ${p}`}>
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
            {loc.values.map(([m, v]) => ` · ${m.toUpperCase()} ${sig(v)}`).join('')}
            {loc.inMask !== undefined && ` · ${t('locMask')}: ${t(loc.inMask ? 'yes' : 'no')}`}
          </div>
        )}
      </div>
      <p className="muted small">{t(editing ? 'editHelp' : 'viewerHint')}</p>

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
