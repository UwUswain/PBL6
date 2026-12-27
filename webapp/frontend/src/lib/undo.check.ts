// Self-check for undo.ts. Run: node src/lib/undo.check.ts
import { undoHistory } from './undo.ts'

function eq(actual: unknown, expected: unknown, what: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

// The reported case: start S0, four erases S1..S4, then ten undos. Expect S3, S2, S1, S0, then S0 for ever (no wrap to S4).
{
  const h = undoHistory(8)  // NiiVue's ring size, to show the limit alone was not the fault
  const d = new Uint8Array(100)
  for (let i = 0; i < 40; i++) d[i] = 1
  h.record(d)
  const states = [d.slice()]
  for (let s = 0; s < 4; s++) { d.fill(0, s * 10, s * 10 + 10); eq(h.record(d), true, `erase ${s + 1} is a step`); states.push(d.slice()) }
  for (let u = 1; u <= 10; u++) {
    const did = h.undo(d)
    eq(did, u <= 4, `undo ${u} did something`)
    if (!same(d, states[Math.max(0, 4 - u)])) throw new Error(`undo ${u}: wrong mask`)
  }
  eq(h.size, 0, 'nothing left to undo')
}

// A click that changes nothing (eraser on empty, a miss) is not a step.
{
  const h = undoHistory(), d = new Uint8Array(10)
  h.record(d)
  eq(h.record(d), false, 'no change, no step')
  d[3] = 1; h.record(d)
  eq(h.size, 1, 'one real step')
}

// 64 and 65 steps with room for 64: all 64 come back; with 65 the first one is gone, undo stops at S1 and not before.
for (const n of [64, 65]) {
  const h = undoHistory(64), d = new Uint8Array(200)
  h.record(d)
  const states = [d.slice()]
  for (let s = 0; s < n; s++) { d[s] = 1; h.record(d); states.push(d.slice()) }
  eq(h.size, 64, `${n} steps: 64 kept`)
  for (let u = 0; u < 70; u++) h.undo(d)
  if (!same(d, states[n - 64])) throw new Error(`${n} steps: undo stopped at the wrong mask`)
}

// Undo, then draw again: the new stroke is the newest step; undo takes it back, then the older steps in order.
{
  const h = undoHistory(), d = new Uint8Array(20)
  h.record(d)
  d[1] = 1; h.record(d)
  d[2] = 1; h.record(d)
  h.undo(d)                       // back to {1}
  d[5] = 1; h.record(d)           // {1, 5}
  eq([...d].flatMap((v, i) => (v ? [i] : [])), [1, 5], 'drawn after undo')
  h.undo(d); eq([...d].flatMap((v, i) => (v ? [i] : [])), [1], 'undo the new stroke')
  h.undo(d); eq([...d].flatMap((v, i) => (v ? [i] : [])), [], 'then the older one')
  eq(h.undo(d), false, 'then nothing')
}

// A new session (loadDrawing resets, then takes its start) never undoes into the last session.
{
  const h = undoHistory(), d = new Uint8Array(10)
  h.record(d); d[0] = 1; h.record(d)
  h.reset()
  const e = new Uint8Array(10).fill(1)
  h.record(e)
  eq(h.undo(e), false, 'nothing from the old session')
  eq([...e], new Array(10).fill(1), 'new start untouched')
}

// Byte limit: big steps are dropped oldest first, the newest always stays.
{
  const h = undoHistory(64, 5 * 1000), d = new Uint8Array(3000)
  h.record(d)
  for (let s = 0; s < 3; s++) { d.fill(1, s * 1000, s * 1000 + 600); h.record(d) }  // 600 voxels = 3000 bytes each
  eq(h.size, 1, 'only the newest fits')
  eq(h.bytes, 3000, 'bytes counted')
}

// Size on a large grid (256 x 256 x 192, 1 mm): a 2 mL lesion erased per step, 64 steps.
{
  const n = 256 * 256 * 192, h = undoHistory(), d = new Uint8Array(n)
  h.record(d)
  const t0 = performance.now()
  for (let s = 0; s < 64; s++) { d.fill(1, s * 2000, s * 2000 + 2000); h.record(d) }
  const ms = (performance.now() - t0) / 64
  console.log(`large grid: history ${(h.bytes / 2 ** 20).toFixed(2)} MB for 64 steps of 2 mL, plus one ${(n / 2 ** 20).toFixed(1)} MB copy; ${ms.toFixed(1)} ms a step`)
}

console.log('undo.check: OK')
