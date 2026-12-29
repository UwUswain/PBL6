// Self-check: node src/lib/atlas.check.ts. Which warning goes with the region names under a version.
import { atlasRows, mmToVoxel, regionAnchors, regionMask, regionKey, regionOfCode, regionsOf, sameRegions, topRegions } from './atlas.ts'
import type { MaskStats, Region } from './api'

const eq = (got: unknown, want: unknown, what: string) => { if (got !== want) throw new Error(`${what}: got ${got}, want ${want}`) }
const base: MaskStats = { volume_ml: 1, lesion_count: 1, hemisphere: 'left', left_ml: 1, right_ml: 0 }
const thal: Region = { region: 'thalamus', side: 'left', ml: 0.9, share: 0.9 }
const fit = (s: Partial<MaskStats>) => topRegions({ ...base, ...s }).fit

eq(fit({ regions: [thal], atlas_fit: 0.92 }), 'ok', 'good fit')
eq(fit({ regions: [thal], atlas_fit: 0.8 }), 'ok', 'fit exactly 0.8 passes, as in portal.py')
eq(fit({ regions: [thal], atlas_fit: 0.79 }), 'low', 'low fit')
eq(fit({ regions: [thal], atlas_fit: 0 }), 'low', 'fit 0 is low, not missing')
eq(fit({ regions: [thal] }), 'missing', 'regions without a fit (edit of an old case)')
eq(fit({ pending: true }), null, 'numbers not computed yet: no names, no warning')
eq(fit({ regions: [], atlas_fit: 0.3 }), null, 'no lesion: no names, no warning')
eq(fit({ atlas_fit: 0.3 }), null, 'no regions (registration failed): no warning here')
eq(fit({ regions: [{ ...thal, share: 0.1 }], atlas_fit: 0.3 }), null, 'only small regions: nothing named')
eq(fit({ regions: [{ ...thal, region: null }], atlas_fit: 0.3 }), null, 'only outside the atlas: nothing named')
eq(topRegions({ ...base, regions: [thal, thal, thal, thal] }).top.length, 3, 'at most 3 names')

// Doctor's atlas tab: every region lands in exactly one group, so the volumes still add up.
const R = (region: Region['region'], share: number): Region => ({ region, side: region ? 'right' : null, ml: share * 2, share })
const rows = atlasRows([R('thalamus', 0.78), R('basal_ganglia', 0.19), R(null, 0.02), R('insula', 0.01)])
eq(rows.major.map((r) => r.region).join(), 'thalamus,basal_ganglia', 'major: named, at least 5%')
eq(rows.minor.map((r) => r.region).join(), 'insula', 'minor: named, under 5%')
eq(rows.outside?.share, 0.02, 'outside the atlas brain: own line even under 5%')
eq(atlasRows([R('frontal', 0.05)]).major.length, 1, 'exactly 5% is major, as in the PDF table')
eq(atlasRows([]).outside, null, 'no regions: no outside line')
const all = [...rows.major, ...rows.minor, rows.outside!]
eq(all.length, 4, 'nothing lost or counted twice')

// Region codes (the list itself is compared with web/regions.py in tests/test_webapp_clinical.py).
const dec = (c: number) => JSON.stringify(regionOfCode(c))
eq(dec(0), JSON.stringify({ region: null, side: null }), 'code 0: outside the atlas brain')
eq(dec(7), JSON.stringify({ region: 'thalamus', side: 'left' }), 'code 7: left thalamus')
eq(dec(17), JSON.stringify({ region: 'thalamus', side: 'right' }), 'code 17: right thalamus')
eq(dec(9) + dec(19), JSON.stringify({ region: 'brainstem', side: null }).repeat(2), 'brainstem has no side, from either code')
eq(dec(1) + dec(11), JSON.stringify({ region: 'frontal', side: 'left' }) + JSON.stringify({ region: 'frontal', side: 'right' }), 'first region, both sides')
const per = regionsOf(new Map([[17, 6], [7, 2], [9, 1], [19, 1]]), 0.5)
eq(per.map((r) => `${regionKey(r)}=${r.share}`).join(), 'thalamus|right=0.6,thalamus|left=0.2,brainstem|=0.2', 'merged by name and side, largest first')
eq(per[0].ml, 3, 'volume from voxels')
eq(sameRegions(per, [{ region: 'thalamus', side: 'right', ml: 3, share: 0.6 }, { region: 'thalamus', side: 'left', ml: 1, share: 0.2 },
  { region: 'brainstem', side: null, ml: 0.5, share: 0.1 }, { region: 'brainstem', side: null, ml: 0.5, share: 0.1 }]), true, 'server lists brainstem twice: still the same')
eq(sameRegions(per, [{ region: 'thalamus', side: 'right', ml: 4, share: 0.8 }, { region: 'thalamus', side: 'left', ml: 1, share: 0.2 }]), false, 'other numbers: not the same')
eq(sameRegions([], []), true, 'empty mask')
// Anchors: inside the mask and inside the region, even when the part in a region is C-shaped (centroid outside it).
const nx = 5, ny = 3, img = new Uint8Array(nx * ny), codes = new Uint8Array(nx * ny), at2 = (i: number, j: number) => j * nx + i
for (const [i, j] of [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2], [1, 2], [2, 2], [4, 1]]) img[at2(i, j)] = 1
for (const [i, j] of [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2], [1, 2], [2, 2]]) codes[at2(i, j)] = 17  // a C around (1, 1)
codes[at2(4, 1)] = 1; codes[at2(1, 1)] = 17  // (1, 1) is in the region but not in the mask
const anc = regionAnchors(img, codes, [nx, ny, 1])
eq(JSON.stringify(anc.get('thalamus|right')), JSON.stringify([0, 1, 0]), 'C-shape: nearest mask voxel of the region to its centroid')
eq(JSON.stringify(anc.get('frontal|left')), JSON.stringify([4, 1, 0]), 'single voxel')
eq(anc.size, 2, 'one anchor per region present in the mask')
for (const [k, [i, j]] of anc) eq(img[at2(i, j)] === 1 && regionKey(regionOfCode(codes[at2(i, j)])) === k, true, `anchor of ${k} inside mask and region`)

// Crosshair mm -> voxel of the region map: inverse of the affine, rounded; outside the grid -> null.
const aff = [[-2, 0, 0, 90], [0, 2, 0, -126], [0, 0, 2, -72], [0, 0, 0, 1]]
eq(JSON.stringify(mmToVoxel([90 - 2 * 10, -126 + 2 * 20, -72 + 2 * 30], aff, [91, 109, 91])), JSON.stringify([10, 20, 30]), 'inverse of a flipped affine')
eq(JSON.stringify(mmToVoxel([90 - 2 * 10 - 0.9, -126 + 2 * 20 + 0.9, -72 + 60], aff, [91, 109, 91])), JSON.stringify([10, 20, 30]), 'rounds to the nearest voxel')
eq(mmToVoxel([200, 0, 0], aff, [91, 109, 91]), null, 'outside the grid')
const rot = [[0, -1, 0, 5], [1, 0, 0, -3], [0, 0, 3, 1], [0, 0, 0, 1]]
eq(JSON.stringify(mmToVoxel([5 - 7, -3 + 4, 1 + 3 * 2], rot, [20, 20, 20])), JSON.stringify([4, 7, 2]), 'rotated axes')
console.log('atlas.check OK')

// Region layer of the viewer: a 4 x 4 x 4 block of left thalamus (code 7) in a 6 x 6 x 6 map; brainstem's two codes are one region.
{
  const n = 6, codes = new Uint8Array(n ** 3), at = (x: number, y: number, z: number) => x + n * (y + n * z)
  for (let z = 1; z < 5; z++) for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) codes[at(x, y, z)] = 7
  codes[at(0, 0, 0)] = 17  // right thalamus: another region
  const fill = regionMask(codes, [n, n, n], 'thalamus|left', false), edge = regionMask(codes, [n, n, n], 'thalamus|left', true)
  const sum = (a: Uint8Array) => a.reduce((s, v) => s + v, 0)
  eq(sum(fill), 64, 'fill: every voxel of the region, no other')
  eq(sum(edge), 64 - 8, 'outline: the block without its 2 x 2 x 2 core')
  eq(edge[at(2, 2, 2)], 0, 'outline: a voxel with all 6 neighbours inside is left out')
  eq(edge[at(1, 2, 2)], 1, 'outline: a face voxel is kept')
  eq(fill[at(0, 0, 0)], 0, 'the other side is not drawn')
  const edgeGrid = new Uint8Array(8).fill(7)
  eq(sum(regionMask(edgeGrid, [2, 2, 2], 'thalamus|left', true)), 8, 'outline: voxels on the edge of the grid count as border')
  eq(sum(regionMask(Uint8Array.from([9, 19, 0, 0]), [4, 1, 1], 'brainstem|', false)), 2, 'brainstem: codes 9 and 19 together')
}
console.log('atlas: region layer ok')
