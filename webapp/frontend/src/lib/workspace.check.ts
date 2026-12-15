// Self-check for workspace.ts. Run: node src/lib/workspace.check.ts
import { choose, effective, modified, parseWorkspace, PRESETS, READING, type Layout, type Workspace } from './workspace.ts'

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
// Saved state: a round trip is lossless, Custom survives presets, broken data falls back to Reading.
const fresh = parseWorkspace(null)
eq([fresh.preset, modified(fresh)], ['reading', false], 'first visit')
const mine: Workspace = { preset: 'custom', current: both, custom: both }
eq(parseWorkspace(JSON.stringify(mine)), mine, 'round trip')
const focus = choose(mine, 'focus')
eq([focus.current, focus.custom, modified(focus)], [PRESETS.focus, both, false], 'preset keeps Custom')
eq(choose(focus, 'custom').current, both, 'back to Custom')
eq(modified({ ...focus, current: both }), true, 'modified')
const wide = { l: { ...both.l, w: 9999 }, r: both.r }
eq(parseWorkspace(JSON.stringify({ preset: 'reading', current: wide, custom: null })).current.l.w, 460, 'saved width clamped')
for (const bad of ['', '{', 'null', '[]', '{"preset":"reading","current":{"l":1,"r":2}}', '{"current":{"l":{"open":true,"mode":"float","w":1}}}']) eq(parseWorkspace(bad), fresh, `bad data ${bad}`)
eq(parseWorkspace(JSON.stringify({ preset: 'custom', current: both, custom: null })).preset, 'reading', 'custom preset without a Custom')
eq(parseWorkspace(JSON.stringify({ preset: 'toString', current: both, custom: null })).preset, 'reading', 'unknown preset')
console.log('workspace.check: all passed')
