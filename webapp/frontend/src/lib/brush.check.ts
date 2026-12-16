// Self-check for brush.ts. Run: node src/lib/brush.check.ts
import type { Niivue } from '@niivue/niivue'
import { edges, footprint, installBrush, parseBrush } from './brush.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const sizes = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21]
eq(sizes.map((size) => footprint({ size, round: false }).length), sizes.map((s) => s * s), 'square sizes')
eq(sizes.map((size) => footprint({ size, round: true }).length), [1, 5, 21, 37, 61, 89, 121, 169, 221, 277, 333], 'round sizes')
for (const size of sizes) eq(Math.max(...footprint({ size, round: true }).map(([i]) => i)), (size - 1) / 2, 'round is as wide as its size')

for (const bad of [null, '', '{', 'null', '[]', '{"size":4}', '{"size":23}', '{"size":-1}', '{"size":"9"}', '{"size":2.5}']) eq(parseBrush(bad), { size: 3, round: false }, `stored ${bad}`)
eq(parseBrush('{"size":9,"round":true}'), { size: 9, round: true }, 'stored brush')

eq(edges([[0, 0]]).length, 4, 'one voxel has four sides')
eq(edges(footprint({ size: 5, round: false })).length, 20, 'no sides inside')

// Painting on a small volume, 8 x 7 x 6
const nv = { drawBitmap: new Uint8Array(336), back: { dims: [3, 8, 7, 6] }, drawPenAxCorSag: 0 } as unknown as Niivue
let cells = footprint({ size: 3, round: false })
installBrush(nv, () => cells)
const count = () => nv.drawBitmap!.reduce((n, v) => n + v, 0), clear = () => nv.drawBitmap!.fill(0)
const planes = (step: number, n: number) => new Set([...nv.drawBitmap!.keys()].filter((i) => nv.drawBitmap![i]).map((i) => Math.floor(i / step) % n)).size
nv.drawPt(4, 3, 2, 1); eq([count(), planes(56, 6)], [9, 1], 'axial'); clear()
nv.drawPenAxCorSag = 1; nv.drawPt(4, 3, 2, 1); eq([count(), planes(8, 7)], [9, 1], 'coronal'); clear()
nv.drawPenAxCorSag = 2; nv.drawPt(4, 3, 2, 1); eq([count(), planes(1, 8)], [9, 1], 'sagittal'); clear()
nv.drawPenAxCorSag = 0; nv.drawPt(0, 0, 2, 1); eq(count(), 4, 'corner: no wrap to the other side'); clear()
nv.drawPt(8, 7, 2, 1); eq(count(), 4, 'one past the far corner'); clear()
cells = footprint({ size: 1, round: true })
nv.drawPenLine([6, 5, 2], [1, 2, 2], 1); eq([count(), nv.drawBitmap![6 + 8 * (5 + 7 * 2)], nv.drawBitmap![1 + 8 * (2 + 7 * 2)]], [6, 1, 1], 'a stroke has no gaps and includes both ends')
nv.drawPenLine([1, 2, 2], [6, 5, 2], 0); eq(count(), 0, 'erasing back the same way leaves nothing')
console.log('brush.check: all passed')
