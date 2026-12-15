/** How the panels sit around the pictures on the study page. Pure layout: nothing here knows about the study. */
export type PresetName = 'reading' | 'focus' | 'processing' | 'custom'
export type PanelKey = 'l' | 'r'
/** push: the pictures make room; overlay: the panel covers them. */
export type PanelMode = 'push' | 'overlay'
export interface PanelLayout { open: boolean; mode: PanelMode; w: number }
export type Layout = Record<PanelKey, PanelLayout>
export type Effective = Record<PanelKey, PanelLayout & { fallback: boolean }>

export const LIMITS: Record<PanelKey, [number, number]> = { l: [250, 460], r: [300, 560] }
export const READING: Layout = { l: { open: false, mode: 'overlay', w: 290 }, r: { open: true, mode: 'push', w: 340 } }
export const PRESETS = {
  reading: READING,
  focus: { l: READING.l, r: { ...READING.r, open: false } },
  // Push on the left: at 1920 px the brain loses 4 %, while an overlay would hide half of DWI.
  processing: { l: { ...READING.l, open: true, mode: 'push' }, r: READING.r },
} satisfies Record<Exclude<PresetName, 'custom'>, Layout>

/** `current` is what the doctor has now, `custom` only changes when they save it. */
export interface Workspace { preset: PresetName; current: Layout; custom: Layout | null }

const base = (ws: Workspace) => (ws.preset === 'custom' && ws.custom) || PRESETS[ws.preset === 'custom' ? 'reading' : ws.preset]
// Layouts are always built with the same key order (PRESETS, or panel() below).
export const same = (a: Layout, b: Layout | null) => JSON.stringify(a) === JSON.stringify(b)
export const modified = (ws: Workspace) => !same(ws.current, base(ws))
export const choose = (ws: Workspace, preset: PresetName): Workspace => ({ ...ws, preset, current: base({ ...ws, preset }) })

/** Reads the saved workspace; anything missing, old or edited by hand falls back to Reading. */
export function parseWorkspace(raw: string | null): Workspace {
  const panel = (k: PanelKey, v: PanelLayout): PanelLayout => {
    if (typeof v.open !== 'boolean' || (v.mode !== 'push' && v.mode !== 'overlay') || !Number.isFinite(v.w)) throw new Error('bad panel')
    return { open: v.open, mode: v.mode, w: clampWidth(k, v.w, Infinity) }
  }
  const layout = (v: Layout) => ({ l: panel('l', v.l), r: panel('r', v.r) })
  try {
    const o = JSON.parse(raw ?? '') as Workspace
    const custom = o.custom ? layout(o.custom) : null
    const known = o.preset === 'custom' ? !!custom : Object.keys(PRESETS).includes(o.preset)
    return { preset: known ? o.preset : 'reading', current: layout(o.current), custom }
  } catch { return { preset: 'reading', current: READING, custom: null } }
}

// Two pictures of about 400 px; narrower and the brain shrinks by more than 10 %. Going back to push needs extra room,
// so a window dragged around the limit does not flicker.
const MIN_VIEWER = 800, BACK = 40

export const clampWidth = (k: PanelKey, w: number, W: number) => Math.round(Math.max(Math.min(LIMITS[k][0], W), Math.min(w, LIMITS[k][1], W)))

/**
 * What is drawn: the chosen layout, narrowed to the window and to temporary states. Derived on every render and never saved,
 * so a small window or an edit session cannot overwrite what the doctor chose.
 * `tempLeft` overrides whether the left panel is open; `fell` says which panels were already falling back to overlay.
 */
export function effective(cur: Layout, W: number, tempLeft: boolean | null, fell: Record<PanelKey, boolean>): Effective {
  const l = { ...cur.l, open: tempLeft ?? cur.l.open, w: clampWidth('l', cur.l.w, W), fallback: false }
  const r = { ...cur.r, w: clampWidth('r', cur.r.w, W), fallback: false }
  const pushed = (p: PanelLayout) => (p.open && p.mode === 'push' ? p.w : 0)
  if (pushed(l) && W - l.w - pushed(r) < MIN_VIEWER + (fell.l ? BACK : 0)) { l.mode = 'overlay'; l.fallback = true }
  if (pushed(r) && W - r.w - pushed(l) < MIN_VIEWER + (fell.r ? BACK : 0)) { r.mode = 'overlay'; r.fallback = true }
  return { l, r }
}
