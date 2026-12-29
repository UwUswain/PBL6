import type { MaskStats, Region } from './api'

/** Regions named under a version (at least 15% of the lesion, at most 3) and whether their names can be trusted.
 *  fit is null when no name is shown; a missing atlas fit is not reported as a low one. */
export function topRegions(s: MaskStats): { top: Region[]; fit: 'ok' | 'low' | 'missing' | null } {
  const top = (s.regions ?? []).filter((r) => r.region && r.share >= 0.15).slice(0, 3)
  return { top, fit: !top.length ? null : s.atlas_fit == null ? 'missing' : s.atlas_fit < 0.8 ? 'low' : 'ok' }
}

/** Rows of the doctor's atlas tab: named regions of at least 5% (as in the PDF), the smaller named ones folded away, and the
 *  part outside the atlas brain always on its own line, whatever its size (the PDF folds it into "others" under 5%). */
export function atlasRows(regions: Region[]): { major: Region[]; minor: Region[]; outside: Region | null } {
  const named = regions.filter((r) => r.region)
  return { major: named.filter((r) => r.share >= 0.05), minor: named.filter((r) => r.share < 0.05), outside: regions.find((r) => !r.region) ?? null }
}

/** Same order as REGIONS in web/regions.py (test_webapp_clinical compares them): code = index + 1, plus 10 on the right, 0 = outside. */
export const REGION_CODES = ['frontal', 'parietal', 'temporal', 'occipital', 'insula', 'basal_ganglia', 'thalamus', 'cerebellum', 'brainstem']

/** Name and side of a region-map code, by the rule of region_stats in web/regions.py (its index -1 means the last one). */
export function regionOfCode(code: number): Pick<Region, 'region' | 'side'> {
  if (!code) return { region: null, side: null }
  const i = (code % 10) - 1, region = REGION_CODES[i < 0 ? REGION_CODES.length - 1 : i]
  return { region, side: region === 'brainstem' ? null : code > 10 ? 'right' : 'left' }
}

/** World mm -> nearest voxel of a grid with this affine (rows of a 4 x 4), or null outside the dims. */
export function mmToVoxel(mm: number[], affine: number[][], dims: number[]): [number, number, number] | null {
  const [[a, b, c, x], [d, e, f, y], [g, h, k, z]] = affine
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g)
  if (!det) return null
  const [p, q, r] = [mm[0] - x, mm[1] - y, mm[2] - z]
  const v = [
    (p * (e * k - f * h) - b * (q * k - f * r) + c * (q * h - e * r)) / det,
    (a * (q * k - f * r) - p * (d * k - f * g) + c * (d * r - q * g)) / det,
    (a * (e * r - q * h) - b * (d * r - q * g) + p * (d * h - e * g)) / det,
  ].map(Math.round) as [number, number, number]
  return v.every((n, i) => n >= 0 && n < dims[i]) ? v : null
}

export const regionKey = (r: Pick<Region, 'region' | 'side'>) => `${r.region ?? ''}|${r.side ?? ''}`
const KEYS = Array.from({ length: 256 }, (_, c) => regionKey(regionOfCode(c)))  // the map is uint8

/**
 * Voxels of one region (name and side, as regionKey) of a region map, as 0/1: all of them, or only its border for an outline (a
 * voxel with one of its 6 neighbours outside the region, or on the edge of the grid). x fastest.
 */
export function regionMask(codes: ArrayLike<number>, [nx, ny, nz]: number[], key: string, edge: boolean): Uint8Array {
  const out = new Uint8Array(codes.length), sxy = nx * ny, inside = (v: number) => KEYS[codes[v]] === key
  for (let v = 0; v < codes.length; v++) {
    if (!inside(v)) continue
    const x = v % nx, y = Math.floor(v / nx) % ny, z = Math.floor(v / sxy)
    out[v] = !edge || x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1
      || !inside(v - 1) || !inside(v + 1) || !inside(v - nx) || !inside(v + nx) || !inside(v - sxy) || !inside(v + sxy) ? 1 : 0
  }
  return out
}

/** Voxel counts per code -> rows like stats.regions, merged by name and side (two codes can both mean brainstem), largest first. */
export function regionsOf(counts: Map<number, number>, voxelMl: number): Region[] {
  const total = [...counts.values()].reduce((a, n) => a + n, 0), by = new Map<string, Region>()
  for (const [code, n] of counts) {
    const k = KEYS[code], r = by.get(k) ?? { ...regionOfCode(code), ml: 0, share: 0 }
    r.ml += n * voxelMl; r.share += n / total
    by.set(k, r)
  }
  return [...by.values()].sort((a, b) => b.share - a.share)
}

/** Whether the browser's regions of the whole mask match the server's for the same version (same map, same mask). */
export function sameRegions(mine: Region[], server: Region[]): boolean {
  const sum = (rs: Region[]) => rs.reduce((m, r) => m.set(regionKey(r), (m.get(regionKey(r)) ?? 0) + r.share), new Map<string, number>())
  const a = sum(mine), b = sum(server)
  return a.size === b.size && [...a].every(([k, s]) => Math.abs(s - (b.get(k) ?? -1)) < 1e-6)
}

/**
 * Per region (name and side) of a mask: the mask voxel in that region nearest the centroid of the mask's part in it, so a jump
 * always lands inside both (a centroid of a split or C-shaped part can fall outside). Ties: first in voxel order. x fastest.
 */
export function regionAnchors(img: ArrayLike<number>, codes: ArrayLike<number>, [nx, ny]: number[]): Map<string, [number, number, number]> {
  const acc = new Map<string, number[]>()
  for (let v = 0; v < img.length; v++) {
    if (!(img[v] > 0)) continue
    const k = KEYS[codes[v]], a = acc.get(k) ?? [0, 0, 0, 0, Infinity, -1]
    a[0] += v % nx; a[1] += Math.floor(v / nx) % ny; a[2] += Math.floor(v / (nx * ny)); a[3]++
    acc.set(k, a)
  }
  for (let v = 0; v < img.length; v++) {
    if (!(img[v] > 0)) continue
    const a = acc.get(KEYS[codes[v]])!
    const d = (v % nx - a[0] / a[3]) ** 2 + (Math.floor(v / nx) % ny - a[1] / a[3]) ** 2 + (Math.floor(v / (nx * ny)) - a[2] / a[3]) ** 2
    if (d < a[4]) { a[4] = d; a[5] = v }
  }
  return new Map([...acc].map(([k, a]) => [k, [a[5] % nx, Math.floor(a[5] / nx) % ny, Math.floor(a[5] / (nx * ny))]]))
}
