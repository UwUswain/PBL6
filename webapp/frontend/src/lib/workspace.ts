/** How the panels sit around the pictures on the study page. Pure layout: nothing here knows about the study. */
export type PresetName = 'reading' | 'focus' | 'processing' | 'custom'
export type PanelKey = 'l' | 'r'
/** push: the pictures make room; overlay: the panel covers them at its side; float: anywhere on top of them. */
export const MODES = ['push', 'overlay', 'float'] as const
export type PanelMode = typeof MODES[number]
/** Place and height, in pixels from the top left of the picture area. Only a floating panel uses them. */
export interface FloatBox { x: number; y: number; h: number }
export interface PanelLayout extends FloatBox { open: boolean; mode: PanelMode; w: number }
export type Layout = Record<PanelKey, PanelLayout>
export type Effective = Record<PanelKey, PanelLayout & { fallback: boolean }>

export const LIMITS: Record<PanelKey, [number, number]> = { l: [250, 460], r: [300, 560] }
const MIN_H = 300
// Where a panel floats the first time. The page keeps it inside the picture area, so the right one ends up at the right edge.
const FLOAT: Record<PanelKey, FloatBox> = { l: { x: 16, y: 40, h: 520 }, r: { x: 9999, y: 40, h: 520 } }
export const READING: Layout = { l: { open: false, mode: 'overlay', w: 290, ...FLOAT.l }, r: { open: true, mode: 'push', w: 340, ...FLOAT.r } }
export const PRESETS = {
  reading: READING,
  focus: { l: READING.l, r: { ...READING.r, open: false } },
  // Push on the left: at 1920 px the brain loses 4 %, while an overlay would hide half of DWI.
  processing: { l: { ...READING.l, open: true, mode: 'push' }, r: READING.r },
} satisfies Record<Exclude<PresetName, 'custom'>, Layout>

/** `current` is what the doctor has now, `custom` only changes when they save it. */
export interface Workspace { preset: PresetName; current: Layout; custom: Layout | null }

const base = (ws: Workspace) => (ws.preset === 'custom' && ws.custom) || PRESETS[ws.preset === 'custom' ? 'reading' : ws.preset]
// What the doctor can see: the place of a panel that does not float is remembered, but is not a change.
const visible = (a: Layout) => [a.l, a.r].map((p) => [p.open, p.mode, p.w, ...(p.mode === 'float' ? [p.x, p.y, p.h] : [])])
export const same = (a: Layout, b: Layout | null) => !!b && JSON.stringify(visible(a)) === JSON.stringify(visible(b))
export const modified = (ws: Workspace) => !same(ws.current, base(ws))
export const choose = (ws: Workspace, preset: PresetName): Workspace => ({ ...ws, preset, current: base({ ...ws, preset }) })

/** Reads the saved workspace; anything broken falls back to Reading. Layouts saved before panels could float get a place. */
export function parseWorkspace(raw: string | null): Workspace {
  const panel = (k: PanelKey, v: PanelLayout): PanelLayout => {
    if (typeof v.open !== 'boolean' || !MODES.includes(v.mode) || !Number.isFinite(v.w)) throw new Error('bad panel')
    const or = (n: unknown, first: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n as number)) : first)
    return { open: v.open, mode: v.mode, w: clampWidth(k, v.w, Infinity), x: or(v.x, FLOAT[k].x), y: or(v.y, FLOAT[k].y), h: Math.max(MIN_H, or(v.h, FLOAT[k].h)) }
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
const MIN_FLOAT = 1100  // narrower, a floating panel hides most of one picture wherever it is

const between = (v: number, lo: number, hi: number) => Math.round(Math.max(Math.min(lo, hi), Math.min(v, hi)))
export const clampWidth = (k: PanelKey, w: number, W: number) => between(w, LIMITS[k][0], Math.min(LIMITS[k][1], W))

/** Which sides of a floating panel are being pulled: [-1 left | 1 right, -1 top | 1 bottom]. [0, 0] moves the whole panel. */
export type Grip = readonly [-1 | 0 | 1, -1 | 0 | 1]
/**
 * A floating panel `b`, as it is on screen in a picture area of W x H, after dragging it by (dx, dy). It stays inside, and the
 * side that is not pulled stays where it is. Returns only what the drag changes, so moving a panel that a small window has
 * squeezed does not overwrite its chosen size.
 */
export function dragFloat(k: PanelKey, b: FloatBox & { w: number; W: number; H: number }, [sx, sy]: Grip, dx: number, dy: number): Partial<PanelLayout> {
  if (!dx && !dy) return {}
  if (!sx && !sy) return { x: between(b.x + dx, 0, b.W - b.w), y: between(b.y + dy, 0, b.H - b.h) }
  const w = between(b.w + sx * dx, LIMITS[k][0], Math.min(LIMITS[k][1], sx > 0 ? b.W - b.x : b.x + b.w))
  const h = between(b.h + sy * dy, MIN_H, sy > 0 ? b.H - b.y : b.y + b.h)
  return { ...(sx && { w }), ...(sx < 0 && { x: Math.round(b.x + b.w - w) }), ...(sy && { h }), ...(sy < 0 && { y: Math.round(b.y + b.h - h) }) }
}

/**
 * What is drawn: the chosen layout, narrowed to the window and to temporary states. Derived on every render and never saved,
 * so a small window or an edit session cannot overwrite what the doctor chose.
 * `tempLeft` overrides whether the left panel is open; `fell` says which panels were already falling back to overlay.
 */
export function effective(cur: Layout, W: number, tempLeft: boolean | null, fell: Record<PanelKey, boolean>): Effective {
  const l = { ...cur.l, open: tempLeft ?? cur.l.open, w: clampWidth('l', cur.l.w, W), fallback: false }
  const r = { ...cur.r, w: clampWidth('r', cur.r.w, W), fallback: false }
  for (const k of ['l', 'r'] as const) { const p = k === 'l' ? l : r; if (p.mode === 'float' && W < MIN_FLOAT + (fell[k] ? BACK : 0)) { p.mode = 'overlay'; p.fallback = true } }
  const pushed = (p: PanelLayout) => (p.open && p.mode === 'push' ? p.w : 0)
  if (pushed(l) && W - l.w - pushed(r) < MIN_VIEWER + (fell.l ? BACK : 0)) { l.mode = 'overlay'; l.fallback = true }
  if (pushed(r) && W - r.w - pushed(l) < MIN_VIEWER + (fell.r ? BACK : 0)) { r.mode = 'overlay'; r.fallback = true }
  return { l, r }
}
