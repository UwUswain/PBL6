// Self-check: node src/lib/atlas.check.ts. Which warning goes with the region names under a version.
import { topRegions } from './atlas.ts'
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
console.log('atlas.check OK')
