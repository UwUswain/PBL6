// Self-check for workspace.ts. Run: node src/lib/workspace.check.ts
import { effective, READING, type Layout } from './workspace.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const none = { l: false, r: false }
const both: Layout = { l: { open: true, mode: 'push', w: 290 }, r: { open: true, mode: 'push', w: 340 } }
const before = structuredClone(both)

// Wide window: both push. Narrow: the left one falls back, the right one still fits, and the choice itself is untouched.
eq([effective(both, 1920, null, none).l.mode, effective(both, 1920, null, none).r.mode], ['push', 'push'], 'wide: both push')
const small = effective(both, 1366, null, none)
eq([small.l.mode, small.l.fallback, small.r.mode, small.r.fallback], ['overlay', true, 'push', false], '1366: left falls back')
eq(both, before, 'choice untouched')

// Hysteresis: at 1440 (810 px left) push fits, but a panel that already fell back needs 40 px more.
eq(effective(both, 1440, null, none).l.mode, 'push', '1440 fits')
eq(effective(both, 1440, null, { l: true, r: false }).l.mode, 'overlay', '1440 after a fallback')
eq(effective(both, 1480, null, { l: true, r: false }).l.mode, 'push', '1480 after a fallback')

// Temporary state of the left panel wins over the choice; widths stay inside the limits and the window.
eq(effective(READING, 1920, true, none).l.open, true, 'temporary left')
eq(effective({ ...both, r: { ...both.r, w: 9999 } }, 1920, null, none).r.w, 560, 'max width')
eq(effective(both, 280, null, none).r.w, 280, 'tiny window')
console.log('workspace.check: all passed')
