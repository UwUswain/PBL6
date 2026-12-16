// The editing brush: which voxels one press touches, and where they are on screen. The same list paints and draws the
// outline, so the two cannot disagree.
import type { Niivue } from '@niivue/niivue'

export interface Brush { size: number; round: boolean }
export const MAX_BRUSH = 21
const FIRST: Brush = { size: 3, round: false }

const isSize = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_BRUSH && (n as number) % 2 === 1

/** The remembered brush, or the first-time one when there is none or it is damaged. */
export function parseBrush(raw: string | null): Brush {
  try {
    const b = JSON.parse(raw ?? '') as Partial<Brush> | null
    return isSize(b?.size) ? { size: b.size, round: b.round === true } : FIRST
  } catch { return FIRST }
}

/** Voxels around the one pressed, as steps along the two axes of the slice. `size` is the width across the middle. */
export function footprint({ size, round }: Brush): [number, number][] {
  const h = (size - 1) / 2, out: [number, number][] = []
  for (let i = -h; i <= h; i++) for (let j = -h; j <= h; j++) if (!round || i * i + j * j <= h * h + h / 2) out.push([i, j])
  return out
}

/** Volume axes along a slice, by NiiVue's plane number: axial, coronal, sagittal. */
export const PLANE: (readonly [number, number])[] = [[0, 1], [0, 2], [1, 2]]

/** The touched voxels that exist: outside the volume there is nothing to paint. */
function touched(cells: [number, number][], at: ArrayLike<number>, [a, b]: readonly [number, number], dims: ArrayLike<number>): [number, number][] {
  return cells.map(([i, j]): [number, number] => [at[a] + i, at[b] + j]).filter(([u, v]) => u >= 0 && v >= 0 && u < dims[a + 1] && v < dims[b + 1])
}

const inside = (p: ArrayLike<number>, dims: ArrayLike<number>) => [0, 1, 2].map((k) => Math.min(Math.max(p[k], 0), dims[k + 1] - 1))

/**
 * Make this instance paint with `cells()`. NiiVue 0.69 only has a square pen, and its strokes leave out the last point.
 * drawPt and drawPenLine are the two methods its mouse code paints with; they are internal, so the version stays pinned
 * and the browser checks count voxels.
 */
export function installBrush(nv: Niivue, cells: () => [number, number][]) {
  nv.drawPt = (x, y, z, value, bitmap = null) => {
    const img = bitmap ?? nv.drawBitmap, dims = nv.back?.dims, plane = PLANE[nv.drawPenAxCorSag]
    if (!img || !dims || !plane) return
    const p = inside([x, y, z], dims)
    for (const [u, v] of touched(cells(), p, plane, dims)) {
      p[plane[0]] = u; p[plane[1]] = v
      img[p[0] + dims[1] * (p[1] + dims[2] * p[2])] = value
    }
  }
  nv.drawPenLine = (from, to, value) => {
    const n = Math.max(...from.map((c, k) => Math.abs(to[k] - c)), 1)
    for (let s = 0; s <= n; s++) nv.drawPt(...from.map((c, k) => Math.round(c + ((to[k] - c) * s) / n)) as [number, number, number], value)
  }
}

/** The edge around a set of voxels, as unit steps on the voxel grid: [u1, v1, u2, v2]. */
export function edges(cells: [number, number][]): [number, number, number, number][] {
  const has = new Set(cells.map(([u, v]) => `${u},${v}`)), out: [number, number, number, number][] = []
  for (const [u, v] of cells) {
    if (!has.has(`${u - 1},${v}`)) out.push([u, v, u, v + 1])
    if (!has.has(`${u + 1},${v}`)) out.push([u + 1, v, u + 1, v + 1])
    if (!has.has(`${u},${v - 1}`)) out.push([u, v, u + 1, v])
    if (!has.has(`${u},${v + 1}`)) out.push([u, v + 1, u + 1, v + 1])
  }
  return out
}

/**
 * What a press at (x, y), in CSS pixels on the canvas, would touch: the plane, and an SVG path around those voxels.
 * Null where nothing can be painted. Uses NiiVue's own screen-to-voxel step, the one its mouse code uses.
 */
export function outline(nv: Niivue, cells: [number, number][], x: number, y: number): { plane: number; path: string } | null {
  const dims = nv.back?.dims, dpr = nv.uiData.dpr ?? 1, X = x * dpr, Y = y * dpr
  const tile = nv.screenSlices.findIndex((s) => { const [l, t, w, h] = s.leftTopWidthHeight; return X > Math.min(l, l + w) && X < Math.max(l, l + w) && Y > t && Y < t + h })
  const plane = nv.screenSlices[tile]?.axCorSag, axes = PLANE[plane]
  if (!dims || !axes || (nv.drawPenAxCorSag >= 0 && nv.drawPenAxCorSag !== plane)) return null  // a stroke stays in its own plane
  const at = nv.screenXY2TextureFrac(X, Y, tile, true)
  if (at[0] < 0) return null
  // Along each screen direction exactly one volume axis changes, evenly: one more point gives the scale.
  const [l, t, w, h] = nv.screenSlices[tile].leftTopWidthHeight, [a, b] = axes
  const X2 = X < l + w / 2 ? X + Math.abs(w) / 4 : X - Math.abs(w) / 4, Y2 = Y < t + h / 2 ? Y + h / 4 : Y - h / 4
  const at2 = nv.screenXY2TextureFrac(X2, Y2, tile, false)
  const px = (u: number) => ((X + ((u / dims[a + 1] - at[a]) * (X2 - X)) / (at2[a] - at[a])) / dpr).toFixed(1)
  const py = (v: number) => ((Y + ((v / dims[b + 1] - at[b]) * (Y2 - Y)) / (at2[b] - at[b])) / dpr).toFixed(1)
  const path = edges(touched(cells, inside(nv.frac2vox(at), dims), axes, dims)).map(([u, v, u2, v2]) => `M${px(u)} ${py(v)}L${px(u2)} ${py(v2)}`).join('')
  return { plane, path }
}
