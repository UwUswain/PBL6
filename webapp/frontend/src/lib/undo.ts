import type { Niivue } from '@niivue/niivue'

/** One undo step: the voxels a change touched and the values they had before it. */
type Step = { at: Int32Array; was: Uint8Array }

/**
 * Linear undo for an editing session. NiiVue's own history is a ring of 8 snapshots: undoing past the oldest wrapped
 * round to the newest (an erased lesion came back as erased) and after 7 steps the start was overwritten.
 * Here each step keeps only the voxels it changed, a step that changes nothing is not one, and when the limits are
 * reached the oldest steps are dropped, so undo stops there instead of restoring a wrong mask. Cancel never relies
 * on it: it closes the drawing and the saved version is untouched.
 */
export function undoHistory(maxSteps = 64, maxBytes = 64 * 2 ** 20) {
  let last: Uint8Array | null = null  // the drawing as of the newest step
  let steps: Step[] = []
  let bytes = 0
  return {
    /** Start of a session (or no drawing): forget everything. */
    reset() { last = null; steps = []; bytes = 0 },
    /** After a change to `now`: one step if any voxel differs, none otherwise. The first call only takes the start. */
    record(now: Uint8Array): boolean {
      if (!last || last.length !== now.length) { last = now.slice(); steps = []; bytes = 0; return false }
      let n = 0
      for (let i = 0; i < now.length; i++) if (now[i] !== last[i]) n++
      if (!n) return false
      const at = new Int32Array(n), was = new Uint8Array(n)
      for (let i = 0, k = 0; k < n; i++) if (now[i] !== last[i]) { at[k] = i; was[k++] = last[i]; last[i] = now[i] }
      steps.push({ at, was })
      bytes += 5 * n
      while (steps.length > maxSteps || (bytes > maxBytes && steps.length > 1)) bytes -= 5 * steps.shift()!.at.length
      return true
    },
    /** Undo the newest step into `now` (the live drawing, at the newest step). False when there is none left. */
    undo(now: Uint8Array): boolean {
      const s = steps.pop()
      if (!s || !last) return false
      bytes -= 5 * s.at.length
      for (let k = 0; k < s.at.length; k++) now[s.at[k]] = last[s.at[k]] = s.was[k]
      return true
    },
    get size() { return steps.length },
    get bytes() { return bytes },
  }
}

/** Route every NiiVue history call of `nv` (pen, shapes, fills, loadDrawing, our erase tools) to `h`. */
export function installUndo(nv: Niivue, h: ReturnType<typeof undoHistory>) {
  nv.drawClearAllUndoBitmaps = () => h.reset()
  nv.drawAddUndoBitmap = () => { if (nv.drawBitmap) h.record(nv.drawBitmap) }  // drawFillOverwrites stays true (NiiVue's default): no merge to do
  nv.drawUndo = () => {
    if (!nv.drawBitmap || !h.undo(nv.drawBitmap)) return
    nv.refreshDrawing(true)
    nv.onDrawingChanged('undo')
  }
}
