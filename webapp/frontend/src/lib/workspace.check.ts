// Self-check for workspace.ts. Run: node src/lib/workspace.check.ts
import { choose, dragFloat, effective, modified, parseWorkspace, PRESETS, READING, type Layout, type Workspace } from './workspace.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}

const none = { l: false, r: false }
const both: Layout = { l: { ...READING.l, open: true, mode: 'push' }, r: { ...READING.r } }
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

// Floating: a layout saved before panels could float keeps Custom and gets a place; bad numbers do too.
const old = { l: { open: true, mode: 'push', w: 300 }, r: { open: true, mode: 'overlay', w: 400 } }
const read = parseWorkspace(JSON.stringify({ preset: 'custom', current: old, custom: old }))
eq([read.preset, read.custom, modified(read)], ['custom', { l: { ...READING.l, ...old.l }, r: { ...READING.r, ...old.r } }, false], 'Custom from an older version')
const odd = { ...READING, r: { ...READING.r, mode: 'float', x: 'a', y: null, h: 5 } }
eq(parseWorkspace(JSON.stringify({ preset: 'reading', current: odd, custom: null })).current.r, { ...READING.r, mode: 'float', h: 300 }, 'bad place')
const floating: Workspace = { preset: 'custom', current: { l: { ...both.l, mode: 'float', x: 30, y: 50, h: 400 }, r: both.r }, custom: both }
eq(parseWorkspace(JSON.stringify(floating)), floating, 'floating round trip')
// The place counts as a change only while the panel floats.
eq([modified(floating), modified({ ...floating, current: { ...floating.current, l: { ...floating.current.l, mode: 'push' } } })], [true, false], 'place is a change only when floating')
eq(modified({ ...floating, custom: { ...floating.current, l: { ...floating.current.l, x: 31 } } }), true, 'moved')
eq(choose(floating, 'reading').current, READING, 'a preset puts the panels back')
// Narrow window: overlay for now, the choice stays.
const keep = structuredClone(floating.current)
eq([1366, 1100, 1099].map((W) => effective(floating.current, W, null, none).l.mode), ['float', 'float', 'overlay'], 'float needs 1100 px')
eq([effective(floating.current, 1120, null, { l: true, r: false }).l.mode, effective(floating.current, 1140, null, { l: true, r: false }).l.mode], ['overlay', 'float'], 'float after a fallback')
eq(floating.current, keep, 'floating choice untouched')
eq(effective(floating.current, 1200, null, none).r.mode, 'push', 'a floating panel takes no room from the pictures')
// Dragging: stays inside, the other side stays put, only what moved is reported.
const at = { x: 100, y: 50, w: 300, h: 400, W: 1000, H: 700 }
eq(dragFloat('l', at, [0, 0], 0, 0), {}, 'a click is not a move')
eq([dragFloat('l', at, [0, 0], 20, -10), dragFloat('l', at, [0, 0], -999, 999), dragFloat('l', at, [0, 0], 999, -999)], [{ x: 120, y: 40 }, { x: 0, y: 300 }, { x: 700, y: 0 }], 'move')
eq([dragFloat('l', at, [1, 0], 50, 9), dragFloat('l', at, [1, 0], 999, 0), dragFloat('l', at, [1, 0], -999, 0)], [{ w: 350 }, { w: 460 }, { w: 250 }], 'right edge')
eq([dragFloat('l', at, [-1, 0], -50, 0), dragFloat('l', at, [-1, 0], -999, 0), dragFloat('l', at, [-1, 0], 999, 0)], [{ w: 350, x: 50 }, { w: 400, x: 0 }, { w: 250, x: 150 }], 'left edge')
eq([dragFloat('l', at, [0, 1], 0, 999), dragFloat('l', at, [1, 1], 10, -999)], [{ h: 650 }, { w: 310, h: 300 }], 'bottom')
eq([dragFloat('l', at, [0, -1], 9, -30), dragFloat('l', at, [0, -1], 0, -999), dragFloat('l', at, [0, -1], 0, 999)], [{ h: 430, y: 20 }, { h: 450, y: 0 }, { h: 300, y: 150 }], 'top edge')
eq([dragFloat('l', at, [-1, -1], -50, 40), dragFloat('l', at, [1, -1], 999, -999)], [{ w: 350, x: 50, h: 360, y: 90 }, { w: 460, h: 450, y: 0 }], 'top corners')
eq(dragFloat('r', { x: 0, y: 0, w: 340, h: 250, W: 1000, H: 250 }, [0, 1], 0, 40), { h: 250 }, 'area lower than the minimum height')
console.log('workspace.check: all passed')
