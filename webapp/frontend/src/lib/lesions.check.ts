// Self-check for lesions.ts. Run: node src/lib/lesions.check.ts  (Node >= 23 runs TypeScript directly)
import { axialSlices, boxMm, componentMask, largestSlice, midlineX, splitLesions } from './lesions.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const dims = [6, 5, 4]
const at = (i: number, j: number, k: number) => (k * dims[1] + j) * dims[0] + i
const eye = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
const mask = (...voxels: [number, number, number][]) => {
  const m = new Uint8Array(dims[0] * dims[1] * dims[2])
  for (const v of voxels) m[at(...v)] = 1
  return m
}

eq(splitLesions(mask(), dims, eye, 1, null).length, 0, 'empty mask')

// Only touching at a corner: one lesion under 26-connectivity.
eq(splitLesions(mask([0, 0, 0], [1, 1, 1]), dims, eye, 1, null).length, 1, 'corner neighbours')

// Two separate blobs, the bigger one first; 2 mm x 1 mm x 1.5 mm voxels = 0.003 mL.
const two = splitLesions(mask([0, 0, 0], [0, 1, 0], [5, 4, 3]), dims, eye, 0.003, 2.5)
eq(two.length, 2, 'two blobs')
eq(two.map((l) => l.voxels), [2, 1], 'sorted by size')
eq(two[0].ml, 0.006, 'volume')
eq(two[0].center, [0, 0.5, 0], 'centre voxel')
eq(two.map((l) => l.side), ['left', 'right'], 'sides')

// Bounding box per lesion, in voxels and in mm along the file's axes (negative spacing still gives a size).
eq([two[0].lo, two[0].hi, two[1].lo, two[1].hi], [[0, 0, 0], [0, 1, 0], [5, 4, 3], [5, 4, 3]], 'bounding boxes')
const diag = splitLesions(mask([1, 1, 1], [2, 2, 2], [3, 1, 3]), dims, eye, 1, null)[0]
eq([diag.lo, diag.hi], [[1, 1, 1], [3, 2, 3]], 'box of a diagonal lesion')
eq(boxMm(diag, [2, -1, 1.5]), [6, 2, 4.5], 'box in mm')
eq(boxMm(two[1], [1, 1, 1]), [1, 1, 1], 'one voxel is one voxel wide')

// With a region map: each lesion counts its voxels per region code; without one, no counts.
const codes = new Uint8Array(dims[0] * dims[1] * dims[2]); codes[at(0, 0, 0)] = 17; codes[at(0, 1, 0)] = 7; codes[at(5, 4, 3)] = 7
const coded = splitLesions(mask([0, 0, 0], [0, 1, 0], [5, 4, 3]), dims, eye, 1, null, codes)
eq(coded.map((l) => [...l.codes!]), [[[17, 1], [7, 1]], [[7, 1]]], 'voxels per code, per lesion')
eq(two[0].codes, undefined, 'no map: no counts')

// A lesion straddling the midline.
eq(splitLesions(mask([2, 0, 0], [3, 0, 0]), dims, eye, 1, 2.5)[0].side, 'both', 'both sides')

// Affine with offset maps the centre to mm; midline is the mean x of the brain voxels.
const shifted = [[2, 0, 0, -10], [0, 1, 0, 0], [0, 0, 1, 5], [0, 0, 0, 1]]
eq(splitLesions(mask([1, 2, 3]), dims, shifted, 1, null)[0].mm, [-8, 2, 8], 'mm centre')
eq(midlineX(mask([0, 0, 0], [4, 1, 2]), dims, shifted), -6, 'midline')
eq(midlineX(mask(), dims, eye), null, 'midline of empty brain')

// Opening slice: most voxels wins; equal areas go to the slice nearest the mask's z-centre.
eq(largestSlice([]), -1, 'no slices')
eq(axialSlices(mask([1, 1, 0], [2, 1, 1], [3, 1, 1], [2, 2, 2]), dims).map((s) => [s[2], s[3]]), [[0, 1], [1, 2], [2, 1]], 'per-slice counts')
// Crosshair anchor: always a mask voxel of the slice's largest 8-connected region, nearest its centroid.
const anchorIn = (m: Uint8Array) => axialSlices(m, dims).every(([x, y, z]) => m[at(x, y, z)] > 0)
eq(axialSlices(mask(), dims), [], 'empty mask: no slices')
eq(axialSlices(mask([3, 2, 1]), dims), [[3, 2, 1, 1]], 'single voxel')
eq(axialSlices(mask([1, 1, 1], [2, 1, 1], [3, 1, 1]), dims)[0], [2, 1, 1, 3], 'one region: its middle voxel')
eq(axialSlices(mask([2, 2, 1], [3, 3, 1]), dims)[0].slice(0, 2), [2, 2], 'diagonal voxels are one region (8-connected); tie -> voxel order')
const split = mask([0, 0, 1], [0, 1, 1], [0, 2, 1], [5, 4, 1])  // 3-voxel column + far single voxel: plain centroid (1.25, 1.75) is empty
eq(axialSlices(split, dims)[0], [0, 1, 1, 4], 'several regions: largest region, count still the whole slice')
const ring = mask([1, 1, 1], [2, 1, 1], [3, 1, 1], [1, 2, 1], [3, 2, 1], [1, 3, 1], [2, 3, 1], [3, 3, 1])  // centre (2,2) is a hole
eq(ring[at(2, 2, 1)], 0, 'ring centroid is outside the mask')
eq(axialSlices(ring, dims)[0].slice(0, 2), [2, 1], 'ring: nearest mask voxel to the centroid, first in voxel order')
eq(axialSlices(mask([0, 0, 1], [0, 1, 1], [5, 3, 1], [5, 4, 1]), dims)[0].slice(0, 2), [0, 0], 'equal regions: first in voxel order')
for (const m of [split, ring, mask([1, 1, 0], [2, 1, 1], [3, 1, 1], [2, 2, 2])]) eq(anchorIn(m), true, 'anchor inside the mask')
eq(largestSlice(axialSlices(mask([1, 1, 0], [2, 1, 1], [3, 1, 1], [2, 2, 2]), dims)), 1, 'largest area')
eq(largestSlice(axialSlices(mask([0, 0, 0], [0, 0, 1], [0, 0, 2], [0, 0, 3]), dims)), 1, 'tie: nearest z-centre then lower z')
eq(largestSlice(axialSlices(mask([0, 0, 1], [0, 0, 2], [0, 0, 3]), dims)), 1, 'tie: middle slice')

// Highlight: the seed's lesion and nothing else; its voxel count equals the split's.
const three = mask([0, 0, 0], [1, 1, 1], [5, 4, 3], [4, 4, 3], [3, 0, 2])
const parts = splitLesions(three, dims, eye, 1, null)
{
  // labels: every voxel names its lesion by its place in the (largest-first) list, the same lesion componentMask picks out
  const labels = new Int32Array(three.length), listed = splitLesions(three, dims, eye, 1, null, null, labels)
  eq(listed.map((l) => l.voxels), parts.map((l) => l.voxels), 'labels change nothing in the list')
  for (let i = 0; i < three.length; i++) {
    const want = three[i] > 0 ? listed.findIndex((l) => componentMask(three, dims, l.seed)[i]) + 1 : 0
    if (labels[i] !== want) throw new Error(`label of voxel ${i}: got ${labels[i]}, expected ${want}`)
  }
}
for (const l of parts) {
  const c = componentMask(three, dims, l.seed)
  eq(c.reduce((a, v) => a + v, 0), l.voxels, `component of seed ${l.seed}: voxel count`)
  eq(c.every((v, i) => !v || three[i] > 0), true, `component of seed ${l.seed}: inside the mask`)
}
eq(componentMask(three, dims, at(2, 2, 2)).some((v) => v), false, 'seed outside the mask: empty')
console.log('lesions.check: all passed')
