// Self-check for windowing.ts. Run: node src/lib/windowing.check.ts
import { percentileRange, toWL } from './windowing.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const ramp = Array.from({ length: 101 }, (_, i) => i)  // 0..100; the 0 is background and ignored
eq(percentileRange(ramp, 0, 100), { min: 1, max: 100 }, 'full range skips zeros')
eq(percentileRange(ramp, 50, 100), { min: 51, max: 100 }, 'upper half')  // index round(0.5*99)=50 -> value 51
eq(percentileRange(ramp, 0, 50, 2, 10), { min: 12, max: 112 }, 'slope and intercept')
eq(percentileRange(ramp, 0, 100, 0), { min: 1, max: 100 }, 'slope 0 means unscaled')
eq(percentileRange(ramp, 0, 100, NaN, NaN), { min: 1, max: 100 }, 'NaN slope and intercept (seen in an ISLES ADC file)')
eq(percentileRange([0, 0, NaN], 0, 100), null, 'nothing but background')
eq(percentileRange(ramp, 0, 100, 1, 0, 10), { min: 11, max: 99 }, 'strided sample: every 11th voxel')
eq(toWL({ min: 100, max: 300 }), { w: 200, l: 200 }, 'width and level')

console.log('windowing.check: all passed')
