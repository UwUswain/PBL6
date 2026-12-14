// Self-check for lesions.ts. Run: node src/lib/lesions.check.ts  (Node >= 23 runs TypeScript directly)
import { midlineX, splitLesions } from './lesions.ts'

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

// A lesion straddling the midline.
eq(splitLesions(mask([2, 0, 0], [3, 0, 0]), dims, eye, 1, 2.5)[0].side, 'both', 'both sides')

// Affine with offset maps the centre to mm; midline is the mean x of the brain voxels.
const shifted = [[2, 0, 0, -10], [0, 1, 0, 0], [0, 0, 1, 5], [0, 0, 0, 1]]
eq(splitLesions(mask([1, 2, 3]), dims, shifted, 1, null)[0].mm, [-8, 2, 8], 'mm centre')
eq(midlineX(mask([0, 0, 0], [4, 1, 2]), dims, shifted), -6, 'midline')
eq(midlineX(mask(), dims, eye), null, 'midline of empty brain')

console.log('lesions.check: all passed')
