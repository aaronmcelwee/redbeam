import { describe, expect, it } from 'vitest'
import { pdfHoldsEverything, type CloseSaveState } from './closeSave.js'

const saved: CloseSaveState = { light: true, lastSave: { tick: 4, kind: 'written' }, tick: 4, changesAtSave: 120, changesNow: 120 }

describe('pdfHoldsEverything', () => {
  it('skips the close save once a save went through and nothing changed since', () => {
    expect(pdfHoldsEverything(saved)).toBe(true)
    expect(pdfHoldsEverything({ ...saved, lastSave: { tick: 4, kind: 'unchanged' } })).toBe(true)
  })
  it('saves after an edit made since the last save', () => {
    expect(pdfHoldsEverything({ ...saved, tick: 5 })).toBe(false)
  })
  it('saves when the store was written some other way, with no tick', () => {
    expect(pdfHoldsEverything({ ...saved, changesNow: 121 })).toBe(false)
  })
  it('saves a file never saved this session, or whose last save did not go through', () => {
    expect(pdfHoldsEverything({ ...saved, lastSave: null })).toBe(false)
    expect(pdfHoldsEverything({ ...saved, changesAtSave: undefined })).toBe(false)
    for (const kind of ['busy', 'failed', 'held', 'elsewhere']) {
      expect(pdfHoldsEverything({ ...saved, lastSave: { tick: 4, kind } })).toBe(false)
    }
  })
  it('saves when the store cannot count, and always in Pro', () => {
    expect(pdfHoldsEverything({ ...saved, changesNow: null })).toBe(false)
    expect(pdfHoldsEverything({ ...saved, light: false })).toBe(false)
  })
})
