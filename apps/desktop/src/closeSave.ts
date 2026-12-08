/**
 * Whether closing may skip saving a PDF: the PDF already holds every change.
 *
 * Closing saved every open PDF again, one after another, and a save that
 * finds nothing new still builds the whole takeoff to compare with the file
 * (14 s on average, up to 90 s, in 0.3.158's save signals). Skipping needs two
 * witnesses that nothing changed since a save went through: the change tick
 * every edit passes through, and the store's own count of rows written
 * (SQLite `total_changes()`), which also sees a change made some other way.
 */
export interface CloseSaveState {
  light: boolean
  /** The last save: how it ended and the change tick it started at. */
  lastSave: { tick: number; kind: string } | null
  /** Changes made so far (Workspace `changeTickRef`). */
  tick: number
  /** `total_changes()` when the last save went through with no change made meanwhile. */
  changesAtSave: number | undefined
  /** `total_changes()` now; null when the store cannot say. */
  changesNow: number | null
}

export function pdfHoldsEverything(s: CloseSaveState): boolean {
  if (!s.light || s.lastSave === null) return false
  if (s.lastSave.kind !== 'written' && s.lastSave.kind !== 'unchanged') return false
  if (s.lastSave.tick < s.tick) return false
  return s.changesAtSave !== undefined && s.changesNow !== null && s.changesNow === s.changesAtSave
}
