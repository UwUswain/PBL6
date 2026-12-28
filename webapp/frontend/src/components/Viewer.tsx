import { DRAG_MODE, Niivue, NVImage, SHOW_RENDER, type NiiVueLocation } from '@niivue/niivue'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBlocker } from 'react-router-dom'

import { footprint, installBrush, MAX_BRUSH, outline, parseBrush, PLANE } from '../lib/brush'
import { api, ApiError, fetchAuthed, type CaseDetail, type MaskStats, type MaskVersion, type Region } from '../lib/api'
import { mmToVoxel, regionAnchors, regionKey, regionMask, regionOfCode, regionsOf, sameRegions } from '../lib/atlas'
import { loadImage } from '../lib/nifti'
import { useI18n, type Key } from '../lib/i18n'
import { axialSlices, boxMm, componentMask, largestSlice, midlineX, splitLesions, type Lesion } from '../lib/lesions'
import { installUndo, undoHistory } from '../lib/undo'
import { toWL } from '../lib/windowing'
import { atlasFitOk, useFormat } from '../pages/doctor/common'

export type Modality = 'dwi' | 'adc' | 'flair'
/** idle: not editing; editing: open, nothing changed; dirty: unsaved changes; saving: upload in flight. */
export type EditState = 'idle' | 'editing' | 'dirty' | 'saving'
type Panel = 'coronal' | 'sagittal' | 'axial' | 'render'
/**
 * dual: axial DWI and ADC side by side, the only layout with a second NiiVue instance; mpr: axial large on the left,
 * coronal and sagittal stacked on the right; quad: four equal panels with 3D.
 */
type Grid = 'dual' | 'mpr' | 'quad'
const PANELS: Record<Grid, Panel[]> = { dual: ['axial'], mpr: ['axial', 'coronal', 'sagittal'], quad: ['coronal', 'sagittal', 'axial', 'render'] }
// Must match .vw-cells in index.css: gap between cells and inner padding (px); MPR columns are 2fr 1fr.
const GAP = 6, PAD = 4
const MAX_3D_ZOOM = 4
// NiiVue shows 0.8 x furthestFromPivot about the pivot at 1x; this much of the brain box's longest side fills a 3D panel with a margin.
const FIT_3D = 0.6
// 3D panel only: some surface shading from the image's own gradients.
const SHADE_3D = 0.2
// Atlas outline opacity (%) while a 3D panel is on screen, chosen by eye (29/12); the 2D-only layouts keep 90%.
const ATLAS_3D = 22, ATLAS_MIN = 10, ATLAS_MAX = 30
const SAVE_TIMEOUT = 60_000  // a mask is a few MB

/** Renders a fragment: toolbar, bars, stage and status line are areas of the study page's grid (.study in index.css). */
interface Props {
  caseId: string
  /** Display choices are remembered per account. */
  userId: string
  /** Where the lesion list and the PDF button go (the result panel). */
  lesionSlot: HTMLElement | null
  pdfSlot: HTMLElement | null
  /** Where the atlas opacity slider goes (the atlas tab). */
  atlasSlot?: HTMLElement | null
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
  onEditSaved?: (saved: MaskVersion) => void
  /** Reports the edit session so the page can lock version switching and approval. */
  onEditStateChange?: (state: EditState) => void
  /** Label of the shown version (e.g. "v2"), written into the new version's note as its source. */
  maskLabel?: string
  /** Shown and compared version with their source, for the comparison legend (e.g. "v3 · V3 Pos/Neg"). */
  compareNames?: [string, string]
  /** Newest version number of the case, to tell a version saved during an edit from older ones. */
  lastVersion?: number
  /** Server statistics of the shown version: per-lesion regions are shown only when the browser's count matches them. */
  stats?: MaskStats
  /** Receives a function that moves the crosshair into the shown mask's part of a region, or null when there is none. */
  onRegionLocator?: (go: ((r: Region) => void) | null) => void
  /** Region (regionKey) whose outline is chosen, for the atlas tab to mark its row; null: none. */
  onRegionShown?: (key: string | null) => void
}

/** Region map on the mask's grid: same size and affine (both written from the DWI; float32 header rounding allowed). */
function sameGrid(a: NVImage, b: NVImage): boolean {
  const [ha, hb] = [a.hdr!, b.hdr!]
  return [1, 2, 3].every((i) => ha.dims[i] === hb.dims[i]) && a.img!.length === b.img!.length
    && ha.affine.every((row, r) => row.every((v, c) => Math.abs(v - hb.affine[r][c]) < 1e-3))
}

/** Raw voxel -> world mm with the file's affine; NiiVue reorients images, so raw voxels cannot go to frac directly. */
function voxelMm(mask: NVImage, [i, j, k]: number[]): number[] {
  return mask.hdr!.affine.slice(0, 3).map((r) => r[0] * i + r[1] * j + r[2] * k + r[3])
}

type Cell = [number, number, number, number, Panel]  // x, y, width, height (px), panel
/** Panel boxes of a layout on a W x H canvas; must match .vw-cells in index.css (MPR columns 2fr 1fr). */
function cells(W: number, H: number, grid: Grid, max: Panel | null): Cell[] {
  const hw = (W - GAP) / 2, hh = (H - GAP) / 2, aw = ((W - GAP) * 2) / 3
  return max || grid === 'dual' ? [[0, 0, W, H, max ?? 'axial']]  // dual: each instance has a canvas of its own
    : grid === 'quad' ? [[0, 0, hw, hh, 'coronal'], [hw + GAP, 0, hw, hh, 'sagittal'], [0, hh + GAP, hw, hh, 'axial'], [hw + GAP, hh + GAP, hw, hh, 'render']]
      : [[0, 0, aw, H, 'axial'], [aw + GAP, 0, W - GAP - aw, hh, 'coronal'], [aw + GAP, hh + GAP, W - GAP - aw, hh, 'sagittal']]
}
// Display axes (ortho mm: 0 = x, 1 = y, 2 = z) shown across and up each 2D panel.
const AXES: Partial<Record<Panel, [number, number]>> = { axial: [0, 1], coronal: [0, 2], sagittal: [1, 2] }

/** Brain box and scene extents in display mm; the brain box again in world mm (wMn, wMx), the space of NiiVue's 3D scene. */
interface Box { mn: number[]; mx: number[]; eMin: ArrayLike<number>; eMax: ArrayLike<number>; wMn: number[]; wMx: number[] }

/**
 * Brain box: voxels of `brain` above 10% of its auto range; voxel -> world mm (affine) -> NiiVue's display ("ortho") mm of `view`.
 */
function brainBox(brain: NVImage, view: NVImage): Box | null {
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
  if (hi[0] < 0 || !eMin || !eMax) return null
  const M = view.mm2ortho ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]  // column-major mat4
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  const wMn = [Infinity, Infinity, Infinity], wMx = [-Infinity, -Infinity, -Infinity]
  for (let c = 0; c < 8; c++) {
    const v = [0, 1, 2].map((a) => ((c >> a) & 1 ? hi[a] + 0.5 : lo[a] - 0.5))  // voxel box corners
    const mm = hdr.affine.slice(0, 3).map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2] + r[3])
    for (let r = 0; r < 3; r++) {
      const o = M[r] * mm[0] + M[4 + r] * mm[1] + M[8 + r] * mm[2] + M[12 + r]
      mn[r] = Math.min(mn[r], o); mx[r] = Math.max(mx[r], o)
      wMn[r] = Math.min(wMn[r], mm[r]); wMx[r] = Math.max(wMx[r], mm[r])
    }
  }
  return { mn, mx, eMin, eMax, wMn, wMx }
}

/**
 * Zoom and pan (NiiVue pan2Dxyzmm) that fill the 2D panels of a layout with the brain box without cropping it.
 * NiiVue 0.69 zooms about the origin, so the pan re-centres the box: visible centre = (c - pan) / k.
 */
function fitPan({ mn, mx, eMin, eMax }: Box, W: number, H: number, grid: Grid, max: Panel | null): [number, number, number, number] {
  // Each panel shows its two axes scaled by s = min(w / fov_a, h / fov_b) (NiiVue keeps the aspect); one zoom k serves
  // every panel, so it must keep the brain box inside each of them. 5% margin, k in [1, 3].
  let k = 3
  for (const [, , cw, ch, p] of cells(W, H, grid, max)) {
    const ax = AXES[p]
    if (!ax) continue
    const [a, b] = ax, w = cw - 2 * PAD, h = ch - 2 * PAD
    const s = Math.min(w / (eMax[a] - eMin[a]), h / (eMax[b] - eMin[b]))
    k = Math.min(k, (0.95 * w) / (s * (mx[a] - mn[a])), (0.95 * h) / (s * (mx[b] - mn[b])))
  }
  k = Math.max(1, k)
  const [x, y, z] = [0, 1, 2].map((a) => (eMin[a] + eMax[a]) / 2 - (k * (mn[a] + mx[a])) / 2)
  return [x, y, z, k]
}

/** A NiiVue instance with the app's view options and W/L gesture; both sides of DWI | ADC are made here. */
function createNv(onWl: () => void, brain: () => Box | null): Niivue {
  const nv = new Niivue({
    backColor: [0, 0, 0, 0],  // transparent: the black cells underneath draw the panels
    show3Dcrosshair: true,
    crosshairColor: [1, 0.78, 0.25, 0.75],
    crosshairWidth: 0.3,  // mm: thicker hides small lesions at this picture size
    isColorbar: false,
    dragAndDropEnabled: false,
    multiplanarShowRender: SHOW_RENDER.ALWAYS,
    isRadiologicalConvention: true,  // a view transform on the RAS-resliced scene (from the affine), not a flip of the data
    showAllOrientationMarkers: true,  // R/L, A/P, S/I on every side of each slice
  })
  // NiiVue's own shortcuts act as soon as the picture has the focus, next to ours: M cycles its drag mode (in "pan" the
  // wheel zooms instead of changing slice), V changes the plane, ? alerts its version. The app's keys are all in onKey.
  nv.keyDownListener = nv.keyUpListener = () => undefined
  const leave = nv.mouseLeaveListener
  nv.mouseLeaveListener = () => {
    const cut = nv.opts.drawingEnabled && !isNaN(nv.drawPenLocation[0])
    leave.call(nv)
    if (cut) { nv.drawAddUndoBitmap(); nv.onDrawingChanged('draw') }  // it paints the stroke but reports it only on mouse up
    nv.clearActiveDragMode()  // NiiVue forgets this: a pan released outside the picture left the wheel on zoom
  }
  nv.onIntensityChange = onWl
  nv.onMouseUp = onWl  // DRAG_MODE.windowing changes cal_min/max without firing onIntensityChange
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
    onWl()
  }
  // NiiVue frames the 3D view on the whole field of view, where the brain filled less than half the panel at 1x: frame and
  // turn it about the brain box instead (a view transform: every 3D layer and the 3D crosshair keep their world mm).
  let gain = 1  // the brain at 1x, relative to NiiVue's own framing
  const pivot = nv.setPivot3D.bind(nv)
  nv.setPivot3D = () => {
    pivot()
    const b = brain(), r = b ? FIT_3D * Math.max(...[0, 1, 2].map((a) => b.wMx[a] - b.wMn[a])) : 0
    gain = r ? nv.furthestFromPivot / r : 1
    if (!b) return
    nv.pivot3D = [0, 1, 2].map((a) => (b.wMn[a] + b.wMx[a]) / 2)
    nv.furthestFromPivot = r
  }
  // NiiVue stops the 3D wheel zoom at 2x, too shallow to look into small lesions. Same step and floor; the ceiling is 4x of
  // NiiVue's framing, whatever ours: past it NiiVue's near plane (tied to the zoom) cuts into the brain. The 2D zoom is
  // another value (yoke3Dto2DZoom is off) and a clip plane still takes the wheel as before.
  const scroll3D = nv.sliceScroll3D.bind(nv)
  nv.sliceScroll3D = (posChange = 0) => {
    if (!posChange || nv.scene.clipPlaneDepthAziElevs[nv.uiData.activeClipPlaneIndex][0] < 1.8) return scroll3D(posChange)
    const max = Math.max(1, MAX_3D_ZOOM / gain)
    nv.scene.volScaleMultiplier = Math.min(max, Math.max(0.5, nv.scene.volScaleMultiplier * (posChange > 0 ? 1.1 : 0.9)))
    nv.drawScene()
  }
  return nv
}

function releaseNv(nv: Niivue, canvas: HTMLCanvasElement) {
  nv.cleanup()  // listeners and observers only; the context is released below
  nv.gl?.getExtension('WEBGL_lose_context')?.loseContext()
  canvas.remove()
}

/** Mouse: left = crosshair (the pen while editing), right or Ctrl+left = W/L, middle or Shift+left = pan. */
function setMouse(nv: Niivue | null, pen: boolean) {
  // Modifiers are off while drawing so a held key never turns a pen stroke into something else.
  nv?.setMouseEventConfig({
    leftButton: pen ? { primary: DRAG_MODE.crosshair } : { primary: DRAG_MODE.crosshair, withCtrl: DRAG_MODE.windowing, withShift: DRAG_MODE.pan },
    rightButton: DRAG_MODE.windowing,
    centerButton: DRAG_MODE.pan,
  })
}

/** Left clicks on the canvas that ended where they began: a drag moves the crosshair, pans, windows or turns the 3D view. */
function onStillClick(c: HTMLCanvasElement, fn: (e: MouseEvent) => void) {
  let at: [number, number] | null = null
  const down = (e: MouseEvent) => { at = e.button === 0 ? [e.clientX, e.clientY] : null }
  const up = (e: MouseEvent) => {
    if (e.button === 0 && at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) <= 4) fn(e)
    at = null
  }
  c.addEventListener('mousedown', down)
  c.addEventListener('mouseup', up)
  return () => { c.removeEventListener('mousedown', down); c.removeEventListener('mouseup', up) }
}

/** A key that belongs to what the user is doing elsewhere: typing, or an open menu. */
const keyTaken = (e: KeyboardEvent) => !!((e.target as Element).closest?.('input:not([type=range], [type=checkbox], [type=radio]), textarea, [contenteditable]') || document.querySelector(':popover-open'))

/** The same voxels for a second instance, with display state (opacity, W/L) of its own. */
const twin = (v: NVImage, opacity: number) => Object.assign(Object.create(Object.getPrototypeOf(v)), v, { opacity }) as NVImage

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

export default function Viewer({ caseId, userId, lesionSlot, pdfSlot, atlasSlot, modalities, maskId, lesionCount, compareId, editable = false, onEditSaved, onReport, onEditStateChange, maskLabel, compareNames, lastVersion = 0, stats, onRegionLocator, onRegionShown }: Props) {
  const { t, lang } = useI18n()
  const f = useFormat()
  const host = useRef<HTMLDivElement>(null)
  const fits = useRef(new WeakMap<Niivue, number[]>())  // the last brain-fit pan and zoom of each instance, for this case
  const box = useRef<{ view: NVImage; box: Box | null } | null>(null)
  const [full, setFull] = useState(false)
  const nvRef = useRef<Niivue | null>(null)
  const adcHost = useRef<HTMLDivElement>(null)
  const adcRef = useRef<Niivue | null>(null)  // the ADC side of DWI | ADC; null in the other layouts
  const [adcReady, setAdcReady] = useState(false)
  const [loads, setLoads] = useState(0)  // finished scene loads of the main instance, for the ADC side to follow
  const linking = useRef(false)
  const [linked, setLinked] = useState(true)  // zoom and pan shared by DWI | ADC; crosshair and slice always are
  const linkedRef = useRef(linked)
  linkedRef.current = linked
  const [side, setSide] = useState<'dwi' | 'adc'>('dwi')  // last one pressed: the zoom buttons and keys act on it when unlinked
  const cache = useRef<Partial<Record<Modality, NVImage>>>({})
  const maskRef = useRef<NVImage | null>(null)
  const compareRef = useRef<NVImage | null>(null)
  const slicesRef = useRef<[number, number, number, number][]>([])
  const positioned = useRef(false)  // the opening slice is chosen once per case, never on version or layout changes
  const maxRef = useRef<Panel | null>(null)
  const gridKey = `viewer-grid:${userId}`
  const [grid, setGrid] = useState<Grid>(() => { try { const g = localStorage.getItem(gridKey); return g === 'mpr' || g === 'quad' ? g : 'dual' } catch { return 'dual' } })  // falls back to MPR when the study has no ADC
  const canDual = modalities.includes('dwi') && modalities.includes('adc')
  const view: Grid = grid === 'dual' && !canDual ? 'mpr' : grid
  const dual = view === 'dual'
  const gridRef = useRef(view)
  gridRef.current = view
  const [help, setHelp] = useState(false)
  const [bgChoice, setBg] = useState<Modality>(modalities.includes('dwi') ? 'dwi' : modalities[0])
  const bg = dual ? 'dwi' : bgChoice
  const maskKey = `viewer-showMask:${userId}`
  const [showMask, setShowMask] = useState(() => { try { return localStorage.getItem(maskKey) !== '0' } catch { return true } })
  const [opacity, setOpacity] = useState(0.5)
  const cross3dKey = `viewer-cross3d:${userId}`
  const [cross3d, setCross3d] = useState(() => { try { return localStorage.getItem(cross3dKey) !== '0' } catch { return true } })
  const atlasKey = `viewer-atlasOpacity:${userId}`
  const [atlasPct, setAtlasPct] = useState(() => { try { const v = Number(localStorage.getItem(atlasKey)); return v >= ATLAS_MIN && v <= ATLAS_MAX ? Math.round(v) : ATLAS_3D } catch { return ATLAS_3D } })
  const atlasPctRef = useRef(atlasPct)
  atlasPctRef.current = atlasPct
  const [maxPanel, setMaxPanel] = useState<Panel | null>(null)
  const show3d = maxPanel ? maxPanel === 'render' : view === 'quad'
  const [radiological, setRadiological] = useState(true)  // screen left = patient right, as in reading rooms
  const [loc, setLoc] = useState<{ mm: number[]; values: [Modality, number][]; inMask?: boolean } | null>(null)
  const [status, setStatus] = useState<string>('')
  const [lesionInfo, setLesionInfo] = useState({ index: -1, count: 0 })
  const [agree, setAgree] = useState<Agreement | null>(null)
  const [lesions, setLesions] = useState<Lesion[]>([])
  const lesionPx = useRef([1, 1, 1])  // voxel spacing of the mask the lesions came from
  // The study's atlas region map: undefined = not asked yet, null = the study has none (404). Asked once per case.
  const regionsRef = useRef<NVImage | null | undefined>(undefined)
  const anchorsRef = useRef<Map<string, [number, number, number]> | null>(null)
  const [regionMap, setRegionMap] = useState<'none' | 'ok' | 'grid' | 'error'>('none')
  const [activeLesion, setActiveLesion] = useState(-1)
  const [lesionsFor, setLesionsFor] = useState<string | null>(null)  // the version the lesion list was computed from
  const lesionsReady = lesionsFor === (maskId ?? null)  // after a save or a version switch the old list stays until the new mask has loaded
  const [shownRegion, setShownRegion] = useState<Region | null>(null)  // experiment: last region located from the atlas tab, drawn
  const labelsRef = useRef<Int32Array | null>(null)  // the shown mask's voxels -> 1 + lesion index, made with the list
  const reveal = useRef(false)  // the pick came from the picture: bring its row into view in the list
  const listRef = useRef<HTMLElement>(null)
  const [allLesions, setAllLesions] = useState(false)
  const [wl, setWl] = useState<{ w: number; l: number } | null>(null)
  const [adcWl, setAdcWl] = useState<{ w: number; l: number } | null>(null)
  const [editing, setEditing] = useState(false)
  const [tool, setTool] = useState<'draw' | 'erase' | 'lesion'>('draw')
  const [lesionMiss, setLesionMiss] = useState(0)  // time of the last click that found no lesion, 0: none to show
  const brushKey = `viewer-brush:${userId}`
  const [brush, setBrush] = useState(() => { try { return parseBrush(localStorage.getItem(brushKey)) } catch { return parseBrush(null) } })
  const foot = useMemo(() => footprint(brush), [brush])
  const footRef = useRef(foot)
  footRef.current = foot
  const outlineRef = useRef<SVGPathElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)  // over the editable picture, in window pixels: the picture can move under it
  const [plane, setPlane] = useState(0)  // slice direction last under the brush, for its size in mm
  const [liveMl, setLiveMl] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  // The edit session is tied to the version it started from, not to whatever the page shows later.
  const [base, setBase] = useState<{ id: string; label: string; last: number } | null>(null)
  const [dirty, setDirty] = useState(false)
  const baseBitmap = useRef<Uint8Array | null>(null)
  const history = useRef(undoHistory())
  const [canUndo, setCanUndo] = useState(false)
  const [, setDrawn] = useState(0)  // bumped on every drawing change: the status bar reads the draft
  const unsure = useRef(false)  // the last save got no clear answer: it may be on the server already

  /** The brush outline under the pointer. Runs after every draw, so it follows zoom, pan, flips, layouts and resizing. */
  const drawOutline = useCallback(() => {
    const nv = nvRef.current, at = pointer.current, r = nv?.canvas?.getBoundingClientRect()
    const o = nv?.opts.drawingEnabled && at && r ? outline(nv, footRef.current, at.x - r.x, at.y - r.y) : null
    outlineRef.current?.setAttribute('d', o?.path ?? '')
    if (o) setPlane(o.plane)
  }, [])

  /** Copy the drawing to the ADC side (same grid: the server checks DWI and ADC at upload). It only displays there. */
  const mirrorDrawing = useCallback(() => {
    const from = nvRef.current, to = adcRef.current
    if (!to?.volumes.length) return
    if (!from?.drawBitmap || !maskRef.current) { if (to.drawBitmap) to.closeDrawing(); return }
    if (!to.drawBitmap && !to.loadDrawing(maskRef.current)) return
    to.drawBitmap!.set(from.drawBitmap)
    to.refreshDrawing(true)
  }, [])

  const updateLive = useCallback(() => {
    mirrorDrawing()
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
    setCanUndo(history.current.size > 0)
    setDrawn((n) => n + 1)
  }, [mirrorDrawing])

  // One NiiVue instance for every layout: switching only moves panels, so crosshair, version, mask, W/L and drawing stay.
  const layout = useCallback((nv: Niivue, grid: Grid, max: Panel | null) => {
    const W = nv.canvas!.clientWidth || 1, H = nv.canvas!.clientHeight || 1
    const type = { coronal: nv.sliceTypeCoronal, sagittal: nv.sliceTypeSagittal, axial: nv.sliceTypeAxial, render: nv.sliceTypeRender }
    nv.setCustomLayout(cells(W, H, grid, max).map(([x, y, w, h, p]) => ({
      sliceType: type[p],
      position: [(x + PAD) / W, (y + PAD) / H, (w - 2 * PAD) / W, (h - 2 * PAD) / H],
    })))
  }, [])

  const showWl = useCallback(() => {
    const v = nvRef.current?.volumes[0]
    setWl(v ? toWL({ min: v.cal_min!, max: v.cal_max! }) : null)
  }, [])
  const showAdcWl = useCallback(() => {
    const v = adcRef.current?.volumes[0], kept = cache.current.adc
    if (!v || !kept) return
    kept.cal_min = v.cal_min; kept.cal_max = v.cal_max  // so ADC looks the same in every layout
    setAdcWl(toWL({ min: v.cal_min!, max: v.cal_max! }))
  }, [])

  // Brain box from DWI (FLAIR's own grid gets its own fit through its display space).
  const fitBrain = useCallback((nv: Niivue) => {
    const view = nv.volumes[0]
    if (!view) return
    if (box.current?.view !== view) box.current = { view, box: brainBox(cache.current.dwi ?? view, view) }
    const b = box.current.box
    const pan = b ? fitPan(b, nv.canvas!.clientWidth || 1, nv.canvas!.clientHeight || 1, gridRef.current, maxRef.current) : [0, 0, 0, 1] as [number, number, number, number]
    fits.current.set(nv, [...pan])  // a copy: NiiVue changes its own array while panning
    nv.setPan2Dxyzmm(pan)
  }, [])

  // New size or layout. Never zoomed or panned by hand since the last fit: fit the brain again. Otherwise leave NiiVue's
  // zoom and pan alone; they are relative to the panel, so the same region stays in view, only larger or smaller.
  const relayout = useCallback((nv: Niivue) => {
    if (!nv.volumes.length || !nv.canvas?.clientWidth) return
    const auto = fits.current.get(nv)?.every((v, i) => Math.abs(v - nv.scene.pan2Dxyzmm[i]) < 1e-4)
    layout(nv, gridRef.current, maxRef.current)
    if (auto) fitBrain(nv)
  }, [layout, fitBrain])

  // NiiVue's own sync only runs from the focused canvas (not for toolbar, keyboard or lesion-list jumps) and calls back
  // without a guard. This one is hung on sync(), which every instance calls after each draw: crosshair by world mm, zoom and
  // pan as they are (same grid, same canvas size) while linked, W/L never.
  const follow = useCallback((from: Niivue, to: Niivue) => {
    if (linking.current || !from.volumes.length || !to.volumes.length) return
    const at = to.mm2frac(from.frac2mm(from.scene.crosshairPos, 0, true) as Parameters<Niivue['mm2frac']>[0], 0, true)
    const pan = from.scene.pan2Dxyzmm
    const moved = [0, 1, 2].some((i) => Math.abs(at[i] - to.scene.crosshairPos[i]) > 1e-6)
    const panned = linkedRef.current && [0, 1, 2, 3].some((i) => Math.abs(pan[i] - to.scene.pan2Dxyzmm[i]) > 1e-6)
    if (!moved && !panned) return
    linking.current = true
    try {
      to.scene.crosshairPos = at
      if (panned) to.setPan2Dxyzmm([pan[0], pan[1], pan[2], pan[3]])
      else to.drawScene()
      if (moved && to === nvRef.current) to.createOnLocationChange()  // the status line reads the main instance
    } finally { linking.current = false }
  }, [])

  const goTo = useCallback((nv: Niivue, mm: number[]) => {
    nv.scene.crosshairPos = nv.mm2frac(mm as unknown as Parameters<Niivue['mm2frac']>[0], 0, true)
    nv.drawScene()
    nv.createOnLocationChange()  // refresh the position line for jumps made in code
  }, [])

  // Create NiiVue once.
  useEffect(() => {
    const nv = createNv(showWl, () => box.current?.box ?? null)
    nvRef.current = nv
    installBrush(nv, () => footRef.current)
    installUndo(nv, history.current)
    nv.sync = drawOutline
    if (import.meta.env.DEV) (window as unknown as { __nv?: Niivue }).__nv = nv  // dev-only hook for browser tests
    let observer: ResizeObserver | null = null
    // A fresh canvas per mount: a canvas whose WebGL context was released cannot be used again (StrictMode remounts).
    const canvas = host.current!.appendChild(document.createElement('canvas'))
    nv.attachToCanvas(canvas).then(() => {
      nv.canvas!.parentElement!.style.backgroundColor = ''  // NiiVue paints the parent black
      nv.setSliceType(nv.sliceTypeMultiplanar)
      void nv.setVolumeRenderIllumination(SHADE_3D)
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
      observer = new ResizeObserver(() => relayout(nv))
      observer.observe(nv.canvas!)
    })
    return () => {
      observer?.disconnect()
      releaseNv(nv, canvas)
      nvRef.current = null; cache.current = {}; maskRef.current = null; compareRef.current = null
    }
  }, [relayout, updateLive, showWl, drawOutline])

  useEffect(() => {
    maxRef.current = maxPanel
    if (nvRef.current) relayout(nvRef.current)
  }, [maxPanel, view, relayout])

  useEffect(() => { positioned.current = false; fits.current = new WeakMap(); regionsRef.current = undefined; setShownRegion(null) }, [caseId])
  useEffect(() => { try { localStorage.setItem(maskKey, showMask ? '1' : '0') } catch { /* not persisted */ } }, [showMask, maskKey])
  useEffect(() => { try { localStorage.setItem(gridKey, grid) } catch { /* not persisted */ } }, [grid, gridKey])
  useEffect(() => { try { localStorage.setItem(atlasKey, String(atlasPct)) } catch { /* not persisted */ } }, [atlasPct, atlasKey])
  useEffect(() => setShownRegion(null), [maskId])  // another version: its atlas rows are other ones
  // NiiVue 0.69's shaded 3D renderer draws the drawing layer as a solid block over the whole volume: the plain one while editing.
  useEffect(() => {
    const nv = nvRef.current
    if (nv?.gl) void nv.setVolumeRenderIllumination(editing ? 0 : SHADE_3D)
  }, [editing])
  useEffect(() => {
    try { localStorage.setItem(cross3dKey, cross3d ? '1' : '0') } catch { /* not persisted */ }
    const nv = nvRef.current
    if (nv) { nv.opts.show3Dcrosshair = cross3d; nv.drawScene() }  // 3D panel only: the 2D crosshair is another option
  }, [cross3d, cross3dKey])

  // The ADC side exists only in the DWI | ADC layout; leaving it releases the WebGL context. DWI stays the main instance,
  // so switching layouts never rebuilds the one that holds the drawing.
  useEffect(() => {
    if (!dual) return
    const nv = createNv(showAdcWl, () => null), canvas = adcHost.current!.appendChild(document.createElement('canvas'))
    let alive = true, observer: ResizeObserver | null = null
    nv.attachToCanvas(canvas).then(() => {
      if (!alive) return
      nv.canvas!.parentElement!.style.backgroundColor = ''
      nv.setSliceType(nv.sliceTypeMultiplanar)
      setMouse(nv, false)
      observer = new ResizeObserver(() => {
        if (!linkedRef.current) relayout(nv)
        else if (nv.volumes.length && canvas.clientWidth) layout(nv, 'dual', null)  // zoom and pan come from the main one
      })
      observer.observe(canvas)
      adcRef.current = nv
      setAdcReady(true)
    })
    return () => {
      alive = false
      observer?.disconnect()
      if (nvRef.current) nvRef.current.sync = drawOutline
      adcRef.current = null
      setAdcReady(false)
      setLinked(true)  // a new ADC side starts on DWI's view
      setSide('dwi')
      releaseNv(nv, canvas)
    }
  }, [dual, layout, relayout, showAdcWl, drawOutline])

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
          lesionPx.current = [px[1], px[2], px[3]]
          let failed = false
          if (regionsRef.current === undefined) {
            try { regionsRef.current = await loadImage(`/cases/${caseId}/regions/file`, 'regions.nii', 'gray') } catch (e) {
              if (e instanceof ApiError && e.status === 404) regionsRef.current = null  // no map (registration failed, or old study)
              else failed = true  // asked again with the next version
            }
          }  // no early return when cancelled: maskRef already holds this mask, so its lesions must still be computed
          const map = regionsRef.current && sameGrid(regionsRef.current, m) ? regionsRef.current.img as ArrayLike<number> : null
          setRegionMap(failed ? 'error' : !regionsRef.current ? 'none' : map ? 'ok' : 'grid')
          anchorsRef.current = map ? regionAnchors(m.img as ArrayLike<number>, map, hdr.dims.slice(1, 4)) : null
          const labels = new Int32Array(m.img!.length)
          setLesions(splitLesions(m.img as ArrayLike<number>, hdr.dims.slice(1, 4), hdr.affine, Math.abs(px[1] * px[2] * px[3]) / 1000, mid, map, labels))
          labelsRef.current = labels
          setLesionsFor(maskId)
          setActiveLesion(-1)
          setAllLesions(false)
        }
        if (!maskId) { maskRef.current = null; slicesRef.current = []; setLesionInfo({ index: -1, count: 0 }); setLesions([]); setLesionsFor(null); anchorsRef.current = null; labelsRef.current = null }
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
        layout(nv, gridRef.current, maxRef.current)
        showWl()
        if (!fits.current.has(nv) || regrid) fitBrain(nv)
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
        setLoads((n) => n + 1)
      } catch (e) {
        if (!cancelled) setStatus(String((e as Error).message ?? e))
      }
    })()
    return () => { cancelled = true }
  }, [caseId, bg, maskId, compareId, layout])  // eslint-disable-line react-hooks/exhaustive-deps

  // The ADC side shows what the main instance has loaded: same masks, its own W/L.
  useEffect(() => {
    const main = nvRef.current, nv = adcRef.current, adc = cache.current.adc
    if (!adcReady || !main?.volumes.length || !nv || !adc) return
    const images = [twin(adc, 1), ...[maskRef.current, compareRef.current].filter((v) => v !== null).map((v) => twin(v, v.opacity))]
    nv.volumes = images
    nv.setVolume(images[0], 0)
    layout(nv, 'dual', null)
    main.sync = () => { follow(main, nv); drawOutline() }
    nv.sync = () => follow(nv, main)
    follow(main, nv)
    mirrorDrawing()
    showAdcWl()
  }, [adcReady, loads, layout, follow, mirrorDrawing, showAdcWl, drawOutline])

  useEffect(() => {
    const nv = nvRef.current
    if (!nv) return
    for (const n of [nv, adcRef.current]) {
      let changed = false
      for (const v of n?.volumes ?? []) {
        const isMask = v.name === maskRef.current?.name
        if (!isMask && v.name !== compareRef.current?.name) continue
        // While editing, the drawing layer shows the mask; the overlay copy would double it.
        // While comparing, the label map shows both masks.
        const want = !showMask || editing || (isMask && !!agree) ? 0 : opacity
        if (v.opacity !== want) { v.opacity = want; changed = true }
      }
      if (changed) n!.updateGLVolume()  // once: it rebuilds every overlay, which is slow on FLAIR's large grid
    }
  }, [showMask, opacity, loads, adcReady, editing, agree])

  // Experiment: the lesion picked in the list drawn over the mask in another colour, on both sides of DWI | ADC. Off while
  // editing (the drawing layer shows the mask), while comparing (the label map has its own colours) and with the mask hidden.
  useEffect(() => {
    const mask = maskRef.current, l = lesions[activeLesion]
    const on = lesionsReady && !!mask && !!l && !editing && !agree && showMask
    const hl = on ? Object.assign(mask!.clone(), { name: `hl-${mask!.name}-${activeLesion}.nii`, opacity: 0.9 }) : null
    if (hl) { hl.img = componentMask(mask!.img as ArrayLike<number>, mask!.hdr!.dims.slice(1, 4), l.seed); hl.colormap = 'blue' }
    for (const n of [nvRef.current, adcRef.current]) {
      if (!n?.volumes.length) continue
      for (const v of n.volumes.filter((x) => x.name.startsWith('hl-'))) n.removeVolume(v)
      if (hl) n.addVolume(n === nvRef.current ? hl : twin(hl, hl.opacity))
    }
  }, [activeLesion, lesions, lesionsReady, editing, agree, showMask, loads, adcReady])
  useEffect(() => setActiveLesion(-1), [maskId])  // another version: the pick was a lesion of the old one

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
    if (nv.drawBitmap) nv.setDrawingEnabled(tool !== 'lesion')  // a click then only moves the crosshair
    setLesionMiss(0)
  }, [tool, editing, liveMl === null])  // eslint-disable-line react-hooks/exhaustive-deps

  /** Erase the whole lesion (26-connected part of the drawing) under a click, as one undo step. */
  const eraseLesion = useCallback((e: MouseEvent) => {
    const nv = nvRef.current, d = nv?.drawBitmap, dims = nv?.back?.dims, r = nv?.canvas?.getBoundingClientRect()  // dims: the drawing's (RAS) grid
    if (!nv || !d || !dims || !r) return
    // from the click itself: NiiVue moves the crosshair only when it next draws, after this handler
    const px = [(e.clientX - r.left) * nv.uiData.dpr!, (e.clientY - r.top) * nv.uiData.dpr!], frac = nv.canvasPos2frac(px)
    if (nv.inRenderTile(px[0], px[1]) >= 0) return  // the 3D view turns, it erases nothing: nothing to say either
    const [x, y, z] = frac[0] < 0 ? [-1, -1, -1] : nv.frac2vox(frac)  // -1: beside the slice
    const part = componentMask(d, dims.slice(1, 4), x < 0 ? -1 : x + dims[1] * (y + dims[2] * z))
    let n = 0
    for (let i = 0; i < d.length; i++) if (part[i]) { d[i] = 0; n++ }
    setLesionMiss(n ? 0 : Date.now())
    if (!n) return
    nv.drawAddUndoBitmap()
    nv.refreshDrawing(true)
    updateLive()
  }, [updateLive])

  useEffect(() => {
    const c = nvRef.current?.canvas
    if (!editing || saving || tool !== 'lesion' || !c) return
    return onStillClick(c, eraseLesion)
  }, [editing, saving, tool, eraseLesion])
  // Reading: a real click on a lesion of the shown version picks it (its row and the blue), at the clicked voxel itself;
  // a click elsewhere keeps the pick. Not while editing (the tools own the clicks), comparing, or with the mask hidden.
  useEffect(() => {
    if (editing || agree || !showMask || !lesions.length || !lesionsReady) return
    const offs = [nvRef.current, adcRef.current].map((nv) => {
      const c = nv?.canvas
      return nv && c ? onStillClick(c, (e) => {
        const mask = maskRef.current, labels = labelsRef.current, r = c.getBoundingClientRect()
        if (!mask || !labels || labels.length !== mask.img!.length) return
        const frac = nv.canvasPos2frac([(e.clientX - r.left) * nv.uiData.dpr!, (e.clientY - r.top) * nv.uiData.dpr!])
        if (frac[0] < 0) return  // the 3D view: turning it is not a pick
        const dims = mask.hdr!.dims, at = mmToVoxel(Array.from(nv.frac2mm(frac, 0, true)).slice(0, 3),  // true: world mm, as the crosshair reports
           mask.hdr!.affine, dims.slice(1, 4))
        const i = at ? labels[at[0] + dims[1] * (at[1] + dims[2] * at[2])] - 1 : -1
        if (i < 0 || i >= lesions.length) return
        if (i >= 10) setAllLesions(true)
        reveal.current = true
        setActiveLesion(i)
      }) : null
    })
    return () => offs.forEach((off) => off?.())
  }, [editing, agree, showMask, lesions, lesionsReady, adcReady])
  // Scroll only the list (never the page or the picture) to the row picked on the picture.
  useEffect(() => {
    if (!reveal.current) return
    reveal.current = false
    const row = listRef.current?.querySelector<HTMLElement>('tbody tr.active'), more = row?.nextElementSibling as HTMLElement | null
    let box = row?.parentElement ?? null
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    if (!row || !box) return
    const top = row.getBoundingClientRect().top, bottom = (more ?? row).getBoundingClientRect().bottom, b = box.getBoundingClientRect()
    if (top < b.top) box.scrollTop -= b.top - top
    else if (bottom > b.bottom) box.scrollTop += Math.min(bottom - b.bottom, top - b.top)
  }, [activeLesion, allLesions])

  useEffect(() => {
    if (!lesionMiss) return
    const id = setTimeout(() => setLesionMiss(0), 3000)
    return () => clearTimeout(id)
  }, [lesionMiss])

  useEffect(() => {
    drawOutline()
    try { localStorage.setItem(brushKey, JSON.stringify(brush)) } catch { /* not persisted */ }
  }, [brush, brushKey, drawOutline])

  useEffect(() => { setMouse(nvRef.current, editing) }, [editing])

  /** Auto W/L (NiiVue's robust range) for the given images; each sequence keeps its own W/L. */
  function autoWl(images: (NVImage | undefined)[]) {
    const nv = nvRef.current
    if (!nv) return
    for (const v of images) if (v && v.robust_max! > v.robust_min!) { v.cal_min = v.robust_min!; v.cal_max = v.robust_max! }
    nv.updateGLVolume()
    showWl()
    const adc = adcRef.current, pane = adc?.volumes[0], kept = cache.current.adc
    if (!adc || !pane || !kept) return
    pane.cal_min = kept.cal_min; pane.cal_max = kept.cal_max
    adc.updateGLVolume()
    showAdcWl()
  }

  const adcTurn = !linked && side === 'adc' && !maxPanel
  function zoom(factor: number) {
    const nv = adcTurn ? adcRef.current : nvRef.current
    if (!nv) return
    const v = nv.volumes[0], p = nv.scene.pan2Dxyzmm, k = p[3], k2 = Math.min(8, Math.max(0.5, k * factor))
    if (!v?.extentsMinOrtho || !v.extentsMaxOrtho) return
    // Keep the visible centre (c - pan) / zoom: NiiVue zooms about the origin, which would slide the brain away.
    const c = [0, 1, 2].map((a) => (v.extentsMinOrtho![a] + v.extentsMaxOrtho![a]) / 2)
    nv.setPan2Dxyzmm([...[0, 1, 2].map((a) => c[a] - (k2 * (c[a] - p[a])) / k), k2] as [number, number, number, number])
  }

  function toggleLink() {
    const main = nvRef.current, adc = adcRef.current
    if (!main || !adc) return
    if (linked) fits.current.set(adc, fits.current.get(main)!)  // from here on it fits itself
    linkedRef.current = !linked
    setLinked(!linked)
    if (adcTurn) follow(adc, main); else follow(main, adc)  // linking again: both take the view of the side in use
  }

  // Reset: zoom/pan (brain fit) and every sequence's W/L back to default; the crosshair (anatomical position) and version stay.
  function resetView() {
    const nv = nvRef.current
    const adc = adcRef.current
    if (nv) { nv.scene.volScaleMultiplier = 1; fitBrain(nv) }  // 3D zoom too; the 3D turn (azimuth, elevation) stays
    if (!linked && adc?.canvas?.clientWidth) fitBrain(adc)
    autoWl(Object.values(cache.current))
  }

  const stopEditing = useCallback(() => {
    const nv = nvRef.current
    if (nv) { nv.setDrawingEnabled(false); nv.closeDrawing() }  // fires onDrawingChanged, which also clears the ADC side
    setEditing(false)
    setLiveMl(null)
    setNote('')
    setDirty(false)
    setCanUndo(false)
    history.current.reset()
    setBase(null)
    baseBitmap.current = null
    unsure.current = false
  }, [])

  // Never end a session on the page's behalf (that silently dropped unsaved edits); saving is blocked instead.
  const saveBlocked = editing && (!editable || !base || maskId !== base.id)

  const editState: EditState = !editing ? 'idle' : saving ? 'saving' : dirty ? 'dirty' : 'editing'
  useEffect(() => { onEditStateChange?.(editState) }, [editState, onEditStateChange])

  // Unsaved changes: ask once before anything takes the page away. The router holds back every move inside the app (links,
  // Back, Forward), beforeunload covers leaving the document, and signing out is neither until it is too late.
  const unsaved = editState === 'dirty' || editState === 'saving', discard = t('discardEdits')
  const blocker = useBlocker(unsaved)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(discard)) blocker.proceed()
    else blocker.reset()
  }, [blocker, discard])
  useEffect(() => {
    if (!unsaved) return
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const leave = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('[data-leave]') && !window.confirm(discard)) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', leave, true)
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leave, true) }
  }, [unsaved, discard])

  function startEditing() {
    if (!maskId) return
    setEditError('')
    setBase({ id: maskId, label: maskLabel ?? '', last: lastVersion })
    setBg('dwi')
    setEditing(true)
  }

  function cancelEditing() {
    if (dirty && !window.confirm(t('discardEdits'))) return
    stopEditing()
  }

  /** Picture for the PDF: what is on screen, both sides of DWI | ADC, each panel labelled with its sequence. */
  function report() {
    const nv = nvRef.current
    if (!nv?.canvas) return
    const adc = dual && !maxPanel ? adcRef.current : null
    const px = nv.canvas.width / (nv.canvas.clientWidth || 1), shift = nv.canvas.width + GAP * px
    const out = document.createElement('canvas')
    out.width = adc ? shift + adc.canvas!.width : nv.canvas.width
    out.height = nv.canvas.height
    const g = out.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, out.width, out.height)
    const boxes = cells(nv.canvas.width / px, nv.canvas.height / px, view, maxPanel)
    // The atlas layer is a reading aid, not a finding: left out of the report picture.
    const atlas = [nv, adc].flatMap((n) => n?.volumes.filter((v) => v.name.startsWith('atlas-')).map((v) => [n, v, v.opacity] as const) ?? [])
    for (const [n, v] of atlas) { v.opacity = 0; n.updateGLVolume() }
    for (const [n, name, x0] of [[nv, bg, 0], [adc, 'adc', shift]] as const) {
      if (!n) continue
      n.drawScene()  // WebGL clears its buffer after each frame: draw and read in the same tick
      g.drawImage(n.canvas!, x0, 0)
      g.fillStyle = '#e9c46a'
      g.font = `600 ${13 * px}px sans-serif`
      for (const [x, y, , , p] of boxes) g.fillText(caption(p, name), x0 + (x + 8) * px, (y + 18) * px)
    }
    for (const [n, v, o] of atlas) { v.opacity = o; n.updateGLVolume() }
    onReport?.(out.toDataURL('image/png'), radiological)
  }

  /** The version an unanswered save may have left behind: newer than this edit's start, same note,
   *  same voxels (one byte each, at the end of the file; the worker rewrites the header). */
  async function findSaved(bytes: Uint8Array, voxels: number, text: string, after: number) {
    const mine = bytes.subarray(-voxels)
    const signal = AbortSignal.timeout(SAVE_TIMEOUT)
    for (const m of (await api<CaseDetail>(`/cases/${caseId}`, { signal })).masks) {
      if (m.version_no <= after || m.source !== 'doctor' || (m.note ?? '') !== text) continue
      const file = (await fetchAuthed(`/masks/${m.id}/file`, signal)).body!.pipeThrough(new DecompressionStream('gzip'))
      const there = new Uint8Array(await new Response(file).arrayBuffer()).subarray(-voxels)
      if (there.length === voxels && there.every((x, i) => x === mine[i])) return m
    }
    return null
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
      const saved = (unsure.current && await findSaved(bytes, nv.drawBitmap!.length, text.slice(0, 1000), base.last))
        || await api<MaskVersion>(`/cases/${caseId}/masks`, { method: 'POST', body, signal: AbortSignal.timeout(SAVE_TIMEOUT) })
      stopEditing()
      onEditSaved?.(saved)
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null
      if (status === 0 || (status ?? 0) >= 500) unsure.current = true
      setEditError(status === 0 ? t('errSaveNetwork') : status !== null && status >= 500 ? t('errSaveServer', { s: status }) : String((e as Error).message ?? e))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => { for (const nv of [nvRef.current, adcRef.current]) nv?.setRadiologicalConvention(radiological) }, [radiological, adcReady])

  // Fullscreen takes the whole page, so panels, tools, state and unsaved drawing all stay.
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
    else document.documentElement.requestFullscreen().catch(() => undefined)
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
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const keys: Record<string, () => void> = {
      ArrowUp: () => nv.moveCrosshairInVox(0, 0, 1),
      ArrowDown: () => nv.moveCrosshairInVox(0, 0, -1),
      n: () => jumpLesion(1),
      p: () => jumpLesion(-1),
      m: () => setShowMask((v) => !v),
      r: () => resetView(),
      '+': () => zoom(1.25),
      '=': () => zoom(1.25),
      '-': () => zoom(0.8),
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

  // Editing keys work wherever the last click left the focus: after the eraser button, the size slider, a tab.
  useEffect(() => {
    if (!editing || saving) return
    const resize = (by: number) => setBrush((b) => ({ ...b, size: Math.min(MAX_BRUSH, Math.max(1, b.size + by)) }))
    const onEditKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
      if (e.altKey || keyTaken(e)) return
      if (ctrl && key === 'z') { nvRef.current?.drawUndo(); updateLive() }
      else if (ctrl) return
      else if (key === 'e') { if (!e.repeat) setTool((x) => (x === 'draw' ? 'erase' : 'draw')) }
      else if (key === '[' || key === 'ơ') resize(-2)  // Vietnamese Telex keyboards turn [ ] into ơ ư
      else if (key === ']' || key === 'ư') resize(2)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onEditKey, true)
    return () => window.removeEventListener('keydown', onEditKey, true)
  }, [editing, saving, updateLive])

  // ? works wherever the last click left the focus (the layout list, a tab, a version), except while typing or with a menu
  // open. An input method can hide the character (key 'Process'); the key's place then tells.
  useEffect(() => {
    const onHelp = (e: KeyboardEvent) => {
      if ((e.key !== '?' && !(e.key === 'Process' && e.code === 'Slash' && e.shiftKey)) || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      if (keyTaken(e)) return
      e.preventDefault()
      setHelp((v) => !v)
    }
    window.addEventListener('keydown', onHelp, true)
    return () => window.removeEventListener('keydown', onHelp, true)
  }, [])

  // ADC can be stored in mm²/s (~0.0008), so round to significant digits, not decimals.
  const sig = (x: number) => x.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { maximumSignificantDigits: 3 })
  const num = (x: number, digits = 2) => x.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { maximumFractionDigits: digits })

  const spacing = nvRef.current?.volumes[0]?.pixDimsRAS, [across, up] = PLANE[plane]
  const brushInfo = `${brush.round ? t('brushDiameter', { s: brush.size, n: foot.length }) : `${brush.size} × ${brush.size} voxel`}${spacing ? ` · ${num(brush.size * spacing[across + 1], 1)} × ${num(brush.size * spacing[up + 1], 1)} mm` : ''}`

  const totalMl = lesions.reduce((a, l) => a + l.ml, 0), many = lesions.length > 1
  const voxelMl = Math.abs(lesionPx.current[0] * lesionPx.current[1] * lesionPx.current[2]) / 1000
  // Names per lesion only when the browser's regions of the whole mask are the server's numbers for this version.
  const regionsOk = useMemo(() => {
    if (!lesions.length || !lesions[0].codes || !stats?.regions || stats.pending) return false
    const all = new Map<number, number>()
    for (const l of lesions) for (const [c, n] of l.codes!) all.set(c, (all.get(c) ?? 0) + n)
    return sameRegions(regionsOf(all, 1), stats.regions)
  }, [lesions, stats])
  useEffect(() => {
    const anchors = anchorsRef.current
    onRegionLocator?.(regionsOk && anchors ? (r: Region) => {
      const at = anchors.get(regionKey(r)), nv = nvRef.current, mask = maskRef.current
      if (shownRegion && regionKey(shownRegion) === regionKey(r)) { setShownRegion(null); return }  // again on the chosen one: unchoose, the crosshair stays
      if (at && nv && mask) { goTo(nv, voxelMm(mask, at)); setActiveLesion(-1); setShownRegion(r.region ? r : null) }  // the crosshair now points at a region, not at that lesion
    } : null)
    return () => onRegionLocator?.(null)
  }, [regionsOk, lesions, onRegionLocator, goTo, shownRegion])
  useEffect(() => onRegionShown?.(shownRegion && regionsOk ? regionKey(shownRegion) : null), [shownRegion, regionsOk, onRegionShown])

  // Experiment: the outline of the located atlas region as a violet layer under the masks (same texture: a voxel in both shows the
  // mask), on both sides of DWI | ADC. Off while editing and comparing, like the lesion highlight. The 3D view adds up a layer's
  // opacity along each ray, so a fill (even at 0.03) or a strong outline hid the lesions inside the region: with the 3D panel on
  // screen the outline is faint (the 2D panels share it), without it the 2D outline is strong.
  useEffect(() => {
    const map = regionsRef.current, key = shownRegion && regionKey(shownRegion)
    const layer = key && map && regionsOk && !editing && !agree ? Object.assign(map.clone(), { name: `atlas-${key}.nii`, opacity: show3d ? atlasPctRef.current / 100 : 0.9 }) : null
    if (layer) Object.assign(layer, { img: regionMask(map!.img as ArrayLike<number>, map!.hdr!.dims.slice(1, 4), key!, true), colormap: 'violet', cal_min: 0, cal_max: 1 })
    for (const n of [nvRef.current, adcRef.current]) {
      if (!n?.volumes.length || (!layer && !n.volumes.some((v) => v.name.startsWith('atlas-')))) continue
      const vols = n.volumes.filter((v) => !v.name.startsWith('atlas-')), at = vols.findIndex((v) => !/^(dwi|adc|flair)\.nii$/.test(v.name))
      if (layer) vols.splice(at < 0 ? vols.length : at, 0, n === nvRef.current ? layer : twin(layer, layer.opacity))
      n.volumes = vols
      n.updateGLVolume()
    }
  }, [shownRegion, show3d, regionsOk, editing, agree, loads, adcReady])
  // The slider changes the layer in place: rebuilding it would redo the region mask on every step.
  useEffect(() => {
    const nv = nvRef.current, layer = show3d ? nv?.volumes.find((v) => v.name.startsWith('atlas-')) : undefined
    if (nv && layer && layer.opacity !== atlasPct / 100) { layer.opacity = atlasPct / 100; nv.updateGLVolume() }
  }, [atlasPct, show3d])
  // While editing, the mask under the crosshair is the draft (NiiVue reports the saved mask layer, which edits do not touch).
  const inMask = (() => {
    const nv = nvRef.current, d = nv?.drawBitmap, dims = nv?.back?.dims
    if (!loc || !editing || !nv || !d || !dims) return loc?.inMask
    const [x, y, z] = nv.frac2vox(nv.scene.crosshairPos)  // the crosshair itself: loc.mm is world mm, which mm2frac does not take by default
    return x >= 0 && y >= 0 && z >= 0 && x < dims[1] && y < dims[2] && z < dims[3] ? d[x + dims[1] * (y + dims[2] * z)] > 0 : false
  })()
  const miss = editing && tool === 'lesion' && !!lesionMiss  // in the status bar: in the toolbar it reflowed the picture
  // Experiment: atlas region under the crosshair, only when the map matches this version (same rule as per-lesion names).
  const crossRegion = (() => {
    const map = regionsRef.current, at = loc && regionsOk && map ? mmToVoxel(loc.mm, map.hdr!.affine, map.hdr!.dims.slice(1, 4)) : null
    if (!at || !map) return null
    const code = (map.img as ArrayLike<number>)[at[0] + map.hdr!.dims[1] * (at[1] + map.hdr!.dims[2] * at[2])]
    return code ? f.region({ ...regionOfCode(code), ml: 0, share: 0 }) : null  // 0: outside the patient's brain
  })()
  const lesionRegions = (l: Lesion) => {
    const top = regionsOf(l.codes!, voxelMl).filter((r) => r.share >= 0.15).slice(0, 3)  // the rule of topRegions: 15%, at most 3
    return top.length ? top.map((r) => `${r.region ? f.region(r) : t('regionOutside')} ${Math.round(r.share * 100)}%`).join(' · ') : t('lesionRegionsSpread')
  }
  const caption = (p: Panel, m: Modality) => (p === 'render' ? t('panel_render') : `${m.toUpperCase()} · ${p[0].toUpperCase()}${p.slice(1)}`)
  const pair = dual && !maxPanel  // both sides on screen
  const boxes: { key: string; panel: Panel; m: Modality; wl: typeof wl }[] = (maxPanel ? [maxPanel] : PANELS[view]).map((p) => ({ key: p, panel: p, m: bg, wl: p === 'axial' || maxPanel ? wl : null }))
  if (pair) boxes.push({ key: 'adc', panel: 'axial', m: 'adc', wl: adcWl })
  const cellClass = maxPanel ? 'single' : view

  return (
    <>
      <div className="viewer-tools" role="toolbar" aria-label={t('viewerTools')}>
        <select className="grid-select" value={view} title={t('gridTip')} aria-label={t('grid')} onChange={(e) => { setGrid(e.target.value as Grid); setMaxPanel(null) }}>
          <option value="dual" disabled={!canDual}>{t('grid_dual')}</option>
          <option value="mpr">{t('grid_mpr')}</option>
          <option value="quad">{t('grid_quad')}</option>
        </select>
        {dual ? modalities.includes('flair') && (
          <button type="button" className="btn-small" disabled={editing} title={t('flairTip')} onClick={() => { setGrid('mpr'); setBg('flair'); setMaxPanel(null) }}>FLAIR</button>
        ) : (
          <div className="seg" role="radiogroup" aria-label={t('background')}>
            {(['dwi', 'adc', 'flair'] as Modality[]).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={bg === m} disabled={!modalities.includes(m) || editing} onClick={() => setBg(m)}>
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        {maskId && (
          <>
            <span className="sep" />
            <label className="check" title={t('showMaskTip')}><input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> {t('locMask')}</label>
            <input type="range" min={0.1} max={1} step={0.05} value={opacity} title={t('opacityTip')} aria-label={t('opacity')} onChange={(e) => setOpacity(Number(e.target.value))} />
            <div className="seg lesion-nav">
              <button type="button" onClick={() => jumpLesion(-1)} disabled={!lesionInfo.count} title={t('lesionPrevTip')} aria-label={t('lesionPrevTip')}>‹</button>
              <span title={t('lesionSlicesTip')}>{t('lesionSlices', { i: lesionInfo.index + 1 || '–', n: lesionInfo.count })}</span>
              <button type="button" onClick={() => jumpLesion(1)} disabled={!lesionInfo.count} title={t('lesionNextTip')} aria-label={t('lesionNextTip')}>›</button>
            </div>
          </>
        )}
        <span className="sep" />
        <button type="button" className="btn-small" onClick={() => autoWl(dual ? [cache.current.dwi, cache.current.adc] : [cache.current[bg]])} disabled={!!status} title={t('autoWlTip')}>{t('autoWl')}</button>
        <div className="seg" role="group" aria-label={t('zoom')}>
          <button type="button" onClick={() => zoom(0.8)} aria-label={t('zoomOut')} title={`${t('zoomOut')} (−)`}>−</button>
          <button type="button" onClick={() => zoom(1.25)} aria-label={t('zoomIn')} title={`${t('zoomIn')} (+)`}>+</button>
        </div>
        {pair && <button type="button" className="btn-small" aria-pressed={linked} onClick={toggleLink} title={t('linkTip')}>{t('link')}</button>}
        <button type="button" className="btn-small" onClick={resetView} title={t('resetTip')}>{t('resetView')}</button>
        <button type="button" className="btn-small" aria-pressed={radiological} title={t('radiological')} aria-label={t('radiological')}
          onClick={() => setRadiological((v) => !v)}>L⇄R</button>
        {show3d && (
          <label className="check" title={t('cross3dTip')}><input type="checkbox" checked={cross3d} onChange={(e) => setCross3d(e.target.checked)} /> {t('cross3d')}</label>
        )}
        <span className="push-right" />
        {maskId && !editing && (
          <button type="button" className="btn-small" onClick={startEditing} disabled={!editable} title={editable ? t('editStartTip') : t('editLocked')}>{t('editStart')}</button>
        )}
        <button type="button" className="btn-small icon-btn" aria-pressed={full} onClick={toggleFull} title={t(full ? 'fullExitTip' : 'fullTip')} aria-label={t(full ? 'fullExitTip' : 'fullTip')}>⛶</button>
        <button type="button" className="btn-small icon-btn" aria-expanded={help} aria-controls="viewer-help" onClick={() => setHelp((v) => !v)} title={t('helpTip')} aria-label={t('helpTip')}>?</button>
      </div>

      <div className="study-bars">
        {editing && (
          <div className="edit-bar" role="toolbar" aria-label={t('editStart')}>
            <div className="seg" role="radiogroup" aria-label={t('editTool')}>
              <button type="button" role="radio" aria-checked={tool === 'draw'} onClick={() => setTool('draw')}>{t('toolDraw')}</button>
              <button type="button" role="radio" aria-checked={tool === 'erase'} onClick={() => setTool('erase')}>{t('toolErase')}</button>
              <button type="button" role="radio" aria-checked={tool === 'lesion'} title={t('toolLesionTip')} onClick={() => setTool('lesion')}>{t('toolLesion')}</button>
            </div>
            <div className={`seg${tool === 'lesion' ? ' off' : ''}`} role="radiogroup" aria-label={t('brushShape')}>
              <button type="button" role="radio" aria-checked={!brush.round} onClick={() => setBrush({ ...brush, round: false })}>{t('brushSquare')}</button>
              <button type="button" role="radio" aria-checked={brush.round} onClick={() => setBrush({ ...brush, round: true })}>{t('brushRound')}</button>
            </div>
            <label className={`inline${tool === 'lesion' ? ' off' : ''}`} title={t('penSizeTip')}>{t('penSize')}
              <input type="range" min={1} max={MAX_BRUSH} step={2} value={brush.size} aria-valuetext={brushInfo} onChange={(e) => setBrush({ ...brush, size: Number(e.target.value) })} />
            </label>
            <span className={`brush-info small${tool === 'lesion' ? ' off' : ''}`}>{brushInfo}</span>
            <button type="button" className="btn-small" disabled={saving || !canUndo} onClick={() => { nvRef.current?.drawUndo(); updateLive() }}>{t('undo')}</button>
            <strong className="live">{liveMl === null ? t('loading') : t('editLive', { v: num(liveMl) })}</strong>
            {base?.label && <span className="small">{t('editFrom', { v: base.label })}</span>}
            <span className={`dirty small${dirty ? '' : ' off'}`}>{t('unsaved')}</span>
            <input className="edit-note" placeholder={t('editNote')} aria-label={t('editNote')} value={note} maxLength={1000} disabled={saving} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="btn-primary" onClick={saveEdit} disabled={saving || liveMl === null || saveBlocked}>{saving ? t('saving') : t('saveEdit')}</button>
            <button type="button" className="btn-small" onClick={cancelEditing} disabled={saving}>{t('cancel')}</button>
          </div>
        )}
        {saveBlocked && <p className="form-error" role="alert">{t('editBlocked')}</p>}
        {editError && <p className="form-error" role="alert">{editError}</p>}
      </div>

      <div className="vw" inert={saving /* a stroke made now would not be in the upload */} tabIndex={0} onKeyDown={onKey} aria-label={t('viewerHelp')}>
        <div className={`vw-cells ${cellClass}`} aria-hidden="true">
          {boxes.map((b) => <div key={b.key} className={`vw-cell ${b.key}${editing && pair && b.m === 'dwi' ? ' drawing' : ''}${pair && !linked && b.m === side ? ' turn' : ''}`} />)}
        </div>
        <div ref={host} className={`vw-host ${pair ? 'left' : ''}`} onMouseDownCapture={() => setSide('dwi')}
          onMouseMoveCapture={(e) => { pointer.current = { x: e.clientX, y: e.clientY }; if (editing) drawOutline() }}
          onMouseLeave={() => { pointer.current = null; drawOutline() }}>
          <svg className={`brush ${tool}`} aria-hidden="true"><path ref={outlineRef} /></svg>
        </div>
        {dual && <div ref={adcHost} className="vw-host right" hidden={!pair} onMouseDownCapture={() => setSide('adc')} />}
        <div className={`vw-cells vw-max ${cellClass}`} role="group" aria-label={t('maximize')}>
          {boxes.map((b) => (
            <div key={b.key} className={`vw-cell-hit ${b.key}`}>
              <span className="vw-cap">
                {caption(b.panel, b.m)}{editing && pair && ` · ${t(b.m === 'dwi' ? 'paneEditing' : 'paneReference')}`}
                {b.wl && b.panel !== 'render' && <span className="wl-readout">W {sig(b.wl.w)} · L {sig(b.wl.l)}</span>}
              </span>
              {b.key !== 'adc' && (
                <button type="button" className="btn-max" onClick={() => setMaxPanel(maxPanel ? null : b.panel)}
                  aria-label={maxPanel ? t('restore') : `${t('maximize')}: ${t(`panel_${b.panel}` as Key)}`}>
                  {maxPanel ? '⤡' : '⤢'}
                </button>
              )}
            </div>
          ))}
        </div>
        {status && <div className="vw-status" role="status">{status}</div>}
        {maskId && !showMask && <div className="vw-hidden" role="status">{t('maskHidden')}</div>}
        {agree && !editing && (
          <p className="compare-legend small" role="status">
            <span className="sw a" /> {t('onlyShown', { v: compareNames?.[0] ?? '' })} {num(agree.onlyA)} mL
            <span className="sw b" /> {t('onlyCompared', { v: compareNames?.[1] ?? '' })} {num(agree.onlyB)} mL
            <span className="sw ab" /> {t('inBoth')} {num(agree.both)} mL
            <strong>{t('agreementDice', { d: num(agree.dice, 3) })}</strong>
          </p>
        )}
        {shownRegion && regionsOk && !editing && !agree && (
          <div className="region-legend small" role="group" aria-label={t('atlasLayer')}>
            <span className="sw region" aria-hidden="true" />
            <strong>{f.region(shownRegion)}</strong>
            <span>{t('atlasLayerNote')}</span>
            {stats && !atlasFitOk(stats) && <span className="tag warn">{t(stats.atlas_fit == null ? 'regionFitMissing' : 'regionFitLow')}</span>}
            <button type="button" className="btn-small" onClick={() => setShownRegion(null)}>{t('atlasLayerOff')}</button>
          </div>
        )}
        {help && (
          <div id="viewer-help" className="viewer-help" role="region" aria-label={t('helpTip')}>
            <ul>{t('helpKeys').split('\n').map((line) => <li key={line}>{line}</li>)}</ul>
            <button type="button" className="btn-small" onClick={() => setHelp(false)}>{t('close')}</button>
          </div>
        )}
      </div>

      <footer className="study-status">
        <span className="vw-loc">
          {loc && <>
            {t('locMm')} {loc.mm.map((v) => num(v, 1)).join('; ')}
            {loc.values.map(([m, v]) => ` · ${m.toUpperCase()} ${sig(v)}`).join('')}
            {inMask !== undefined && ` · ${t('locMask')}: ${t(inMask ? 'yes' : 'no')}`}
            {crossRegion && <span className="loc-region" title={t('locRegionTip')}> · {t('locRegion')}: {crossRegion}{!atlasFitOk(stats!) && ` (${t('regionFitLow').toLowerCase()})`}</span>}
          </>}
        </span>
        <span className="status-note">{t('aiDisclaimer')}</span>
        <span className={`status-hint${miss ? ' warn' : ''}`} role="status">{t(miss ? 'toolLesionMiss' : editing ? 'editHelp' : 'viewerHint')}</span>
      </footer>

      {pdfSlot && maskId && onReport && !editing && !compareId && createPortal(  // compare draws two versions; the report describes one
        <button type="button" className="btn-small" onClick={report} disabled={!!status} title={t('exportPdfTip')}>{t('exportPdf')}</button>, pdfSlot)}
      {atlasSlot && createPortal(
        <div className="atlas-opacity">
          <div className="atlas-op-row">
            <label htmlFor="atlas-op">{t('atlasOpacity')}</label>
            <input id="atlas-op" type="range" min={ATLAS_MIN} max={ATLAS_MAX} step={1} value={atlasPct} disabled={!show3d} aria-valuetext={`${atlasPct}%`} onChange={(e) => setAtlasPct(Number(e.target.value))} />
            <button type="button" className="btn-small atlas-op-step" aria-label={t('atlasOpacityLess')} disabled={!show3d || atlasPct <= ATLAS_MIN} onClick={() => setAtlasPct(atlasPct - 1)}>−</button>
            <output htmlFor="atlas-op" aria-live="polite">{atlasPct}%</output>
            <button type="button" className="btn-small atlas-op-step" aria-label={t('atlasOpacityMore')} disabled={!show3d || atlasPct >= ATLAS_MAX} onClick={() => setAtlasPct(atlasPct + 1)}>+</button>
            <button type="button" className="btn-small" title={t('atlasOpacityReset', { n: ATLAS_3D })} aria-label={t('atlasOpacityReset', { n: ATLAS_3D })} disabled={!show3d} onClick={() => setAtlasPct(ATLAS_3D)}>↺</button>
          </div>
          <p className="small muted">{t('atlasOpacity3d')}</p>
        </div>, atlasSlot)}
      {lesionSlot && maskId && !editing && !lesionsReady && createPortal(<p className="lesion-updating small muted" role="status">{t('lesionsUpdating')}</p>, lesionSlot)}
      {lesionSlot && maskId && !editing && lesionsReady && lesions.length > 0 && createPortal(
        <section ref={listRef} className="lesion-list" aria-label={t('lesionList')}>
          {lesionCount !== undefined && lesionCount !== lesions.length && (
            <p className="form-error small" role="status">{t('lesionMismatch', { a: lesions.length, b: lesionCount })}</p>
          )}
          {(regionMap === 'grid' || (regionMap === 'ok' && stats?.regions && !stats.pending && !regionsOk)) && <p className="small warn" role="status">{t('lesionRegionsMismatch')}</p>}
          {regionMap === 'error' && <p className="small muted" role="status">{t('lesionRegionsError')}</p>}
          {regionMap === 'none' && !!stats?.regions?.length && <p className="small muted" role="status">{t('lesionRegionsNoMap')}</p>}
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>mL</th>{many && <th title={t('lesionShareTip')}>%</th>}<th>{t('lesionSide')}</th><th /></tr></thead>
              <tbody>
                {(allLesions ? lesions : lesions.slice(0, 10)).map((l, i) => {
                  const share = l.ml / totalMl, box = boxMm(l, lesionPx.current).map((v) => num(v, 1))
                  return (
                    <Fragment key={i}>
                      <tr className={i === activeLesion ? 'active' : ''}>
                        <td>{i + 1}</td>
                        <td>{num(l.ml, 3)}</td>
                        {many && <td>{share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`}</td>}
                        <td>{l.side ? t(`hemi_${l.side}` as Key) : '–'}</td>
                        <td className="row-actions">
                          <button type="button" className="btn-small" aria-pressed={i === activeLesion}
                            onClick={() => {
                              const nv = nvRef.current
                              if (i === activeLesion) setActiveLesion(-1)  // again on the chosen one: unpick, the view stays where it is
                              else if (nv) { goTo(nv, l.mm); setActiveLesion(i) }
                            }}>
                            {t('lesionGo')}
                          </button>
                        </td>
                      </tr>
                      <tr className={`lesion-more${i === activeLesion ? ' active' : ''}`}>
                        <td colSpan={many ? 5 : 4} className="small muted">
                          <span title={t('lesionSpanTip')}>{t('lesionSpan', { a: l.lo[2] + 1, b: l.hi[2] + 1, n: l.hi[2] - l.lo[2] + 1 })}</span>
                          {' · '}<span title={t('lesionBoxTip')}>{t('lesionBox', { x: box[0], y: box[1], z: box[2] })}</span>
                          {' · '}<details>
                            <summary title={t('lesionCentreTip')}>{t('lesionCentre')}</summary>
                            {' '}{l.mm.map((v) => num(v, 1)).join('; ')}
                          </details>
                          {regionsOk && l.codes && (
                            <span className="lesion-regions" title={t('lesionRegionsTip')}>
                              {lesionRegions(l)}{!atlasFitOk(stats!) && <> <span className="tag warn">{t(stats!.atlas_fit == null ? 'regionFitMissing' : 'regionFitLow')}</span></>}
                            </span>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          {lesions.length > 10 && (
            <button type="button" className="btn-small" onClick={() => setAllLesions((v) => !v)}>
              {allLesions ? t('showLess') : t('showMore', { n: lesions.length - 10 })}
            </button>
          )}
        </section>, lesionSlot)}
    </>
  )
}
