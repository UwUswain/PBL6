export type Side = 'left' | 'right' | 'both'

export interface Lesion {
  voxels: number
  ml: number
  /** Centre in the file's own voxel grid. */
  center: [number, number, number]
  /** Centre in world mm (file affine). */
  mm: number[]
  side: Side | null
  /** Smallest and largest voxel index on each axis of the file's grid: the lesion's bounding box. */
  lo: [number, number, number]
  hi: [number, number, number]
  /** Flat index of one of its voxels, to pick the lesion out again (componentMask). */
  seed: number
  /** Voxels per atlas region code, when a region map on the same grid was given. */
  codes?: Map<number, number>
}

/** x (mm) of the brain's mid-plane: mean x of the non-zero voxels, same as web/inference.py midline_x. */
export function midlineX(brain: ArrayLike<number>, [nx, ny]: number[], affine: number[][]): number | null {
  const [a, b, c, d] = affine[0]
  let n = 0, sum = 0
  for (let v = 0; v < brain.length; v++) {
    if (!(brain[v] > 0)) continue
    const i = v % nx, j = Math.floor(v / nx) % ny, k = Math.floor(v / (nx * ny))
    sum += a * i + b * j + c * k + d
    n++
  }
  return n ? sum / n : null
}

/**
 * Split a binary mask (x fastest) into 26-connected lesions, largest first.
 * Same connectivity as scipy.ndimage.label(structure=np.ones((3,3,3))) in web/inference.py lesion_stats,
 * and the same side rule: >= 90 % of the voxels left of the midline -> left, <= 10 % -> right.
 * regions: the study's atlas region map on the mask's grid; each lesion then counts its voxels per region code.
 * labels: filled with each voxel's lesion as 1 + its index in the result (0: no lesion), to find a clicked lesion by lookup.
 */
export function splitLesions(img: ArrayLike<number>, [nx, ny, nz]: number[], affine: number[][], voxelMl: number, midX: number | null, regions?: ArrayLike<number> | null, labels?: Int32Array): Lesion[] {
  const seen = new Uint8Array(nx * ny * nz)
  const stack = new Int32Array(nx * ny * nz)
  const out: Lesion[] = []
  const ax = affine[0]
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !(img[start] > 0)) continue
    let top = 0, n = 0, si = 0, sj = 0, sk = 0, left = 0
    const lo: [number, number, number] = [nx, ny, nz], hi: [number, number, number] = [-1, -1, -1]
    const codes = regions ? new Map<number, number>() : undefined
    stack[top++] = start
    seen[start] = 1
    const id = out.length + 1
    while (top) {
      const v = stack[--top]
      if (labels) labels[v] = id
      const i = v % nx, j = Math.floor(v / nx) % ny, k = Math.floor(v / (nx * ny))
      n++; si += i; sj += j; sk += k
      if (codes) codes.set(regions![v], (codes.get(regions![v]) ?? 0) + 1)
      if (i < lo[0]) lo[0] = i; if (i > hi[0]) hi[0] = i
      if (j < lo[1]) lo[1] = j; if (j > hi[1]) hi[1] = j
      if (k < lo[2]) lo[2] = k; if (k > hi[2]) hi[2] = k
      if (midX !== null && ax[0] * i + ax[1] * j + ax[2] * k + ax[3] < midX) left++  // NIfTI world: +x is the patient's right
      for (let dk = -1; dk <= 1; dk++) {
        const z = k + dk
        if (z < 0 || z >= nz) continue
        for (let dj = -1; dj <= 1; dj++) {
          const y = j + dj
          if (y < 0 || y >= ny) continue
          for (let di = -1; di <= 1; di++) {
            const x = i + di
            if (x < 0 || x >= nx) continue
            const w = (z * ny + y) * nx + x
            if (!seen[w] && img[w] > 0) { seen[w] = 1; stack[top++] = w }
          }
        }
      }
    }
    const center: [number, number, number] = [si / n, sj / n, sk / n]
    const share = left / n
    out.push({
      voxels: n,
      ml: n * voxelMl,
      center,
      mm: affine.slice(0, 3).map((r) => r[0] * center[0] + r[1] * center[1] + r[2] * center[2] + r[3]),
      side: midX === null ? null : share >= 0.9 ? 'left' : share <= 0.1 ? 'right' : 'both',
      lo,
      hi,
      seed: start,
      ...(codes && { codes }),
    })
  }
  const order = out.map((_, i) => i).sort((p, q) => out[q].voxels - out[p].voxels)  // stable: same order as sorting out itself
  if (labels) {
    const rank = new Int32Array(out.length + 1)
    order.forEach((i, r) => { rank[i + 1] = r + 1 })
    for (let v = 0; v < labels.length; v++) if (labels[v]) labels[v] = rank[labels[v]]
  }
  return order.map((i) => out[i])
}

/** The 26-connected lesion holding voxel `seed`, as a 0/1 volume of the same grid (x fastest). */
export function componentMask(img: ArrayLike<number>, [nx, ny, nz]: number[], seed: number): Uint8Array {
  const out = new Uint8Array(nx * ny * nz)
  if (!(img[seed] > 0)) return out
  const stack = [seed]
  out[seed] = 1
  while (stack.length) {
    const v = stack.pop()!, i = v % nx, j = Math.floor(v / nx) % ny, k = Math.floor(v / (nx * ny))
    for (let dk = -1; dk <= 1; dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i + di, y = j + dj, z = k + dk
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue
      const w = (z * ny + y) * nx + x
      if (!out[w] && img[w] > 0) { out[w] = 1; stack.push(w) }
    }
  }
  return out
}

/** Bounding box size in mm along the file's three voxel axes (not the largest diameter): voxels spanned x |spacing|. */
export function boxMm(l: Lesion, spacing: number[]): number[] {
  return [0, 1, 2].map((a) => (l.hi[a] - l.lo[a] + 1) * Math.abs(spacing[a]))
}

/**
 * Axial slices (third voxel axis) holding mask voxels: [anchor x, anchor y, z, voxel count].
 * The anchor is the voxel of the slice's largest 8-connected region nearest that region's centroid, so it is always
 * inside the mask (a centroid of several regions, or of a C-shaped one, can fall on healthy tissue).
 * Equal-area regions and equidistant voxels: the first in voxel order (lowest y, then x) wins.
 */
export function axialSlices(img: ArrayLike<number>, [nx, ny, nz]: number[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  const seen = new Uint8Array(nx * ny), stack = new Int32Array(nx * ny)
  for (let z = 0; z < nz; z++) {
    const base = z * nx * ny
    let n = 0, best: number[] = []
    seen.fill(0)
    for (let start = 0; start < nx * ny; start++) {
      if (seen[start] || !(img[base + start] > 0)) continue
      const region: number[] = []
      let top = 0
      stack[top++] = start; seen[start] = 1
      while (top) {
        const v = stack[--top], x = v % nx, y = (v - x) / nx
        region.push(v)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy, w = yy * nx + xx
          if (xx >= 0 && xx < nx && yy >= 0 && yy < ny && !seen[w] && img[base + w] > 0) { seen[w] = 1; stack[top++] = w }
        }
      }
      n += region.length
      if (region.length > best.length) best = region
    }
    if (!n) continue
    best.sort((a, b) => a - b)  // flood-fill order is not voxel order; sort so ties are deterministic
    const cx = best.reduce((a, v) => a + (v % nx), 0) / best.length, cy = best.reduce((a, v) => a + Math.floor(v / nx), 0) / best.length
    let anchor = best[0], d0 = Infinity
    for (const v of best) { const d = (v % nx - cx) ** 2 + (Math.floor(v / nx) - cy) ** 2; if (d < d0) { d0 = d; anchor = v } }
    out.push([anchor % nx, Math.floor(anchor / nx), z, n])
  }
  return out  // shortcut: assumes the third voxel axis is roughly axial (true for ISLES); reorient for oblique uploads
}

/** Index of the slice with the most mask voxels; ties go to the one nearest the mask's z-centre, then the lower z. */
export function largestSlice(slices: [number, number, number, number][]): number {
  if (!slices.length) return -1
  const total = slices.reduce((a, s) => a + s[3], 0)
  const zc = slices.reduce((a, s) => a + s[2] * s[3], 0) / total
  let best = 0
  for (let i = 1; i < slices.length; i++) {
    const [s, b] = [slices[i], slices[best]]
    if (s[3] > b[3] || (s[3] === b[3] && Math.abs(s[2] - zc) < Math.abs(b[2] - zc))) best = i
  }
  return best
}
