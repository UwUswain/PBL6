export type Side = 'left' | 'right' | 'both'

export interface Lesion {
  voxels: number
  ml: number
  /** Centre in the file's own voxel grid. */
  center: [number, number, number]
  /** Centre in world mm (file affine). */
  mm: number[]
  side: Side | null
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
 */
export function splitLesions(img: ArrayLike<number>, [nx, ny, nz]: number[], affine: number[][], voxelMl: number, midX: number | null): Lesion[] {
  const seen = new Uint8Array(nx * ny * nz)
  const stack = new Int32Array(nx * ny * nz)
  const out: Lesion[] = []
  const ax = affine[0]
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !(img[start] > 0)) continue
    let top = 0, n = 0, si = 0, sj = 0, sk = 0, left = 0
    stack[top++] = start
    seen[start] = 1
    while (top) {
      const v = stack[--top]
      const i = v % nx, j = Math.floor(v / nx) % ny, k = Math.floor(v / (nx * ny))
      n++; si += i; sj += j; sk += k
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
    })
  }
  return out.sort((p, q) => q.voxels - p.voxels)
}
