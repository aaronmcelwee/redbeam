import { describe, expect, it } from 'vitest'
import { visibleTabs } from './tabOverflow.js'

describe('visibleTabs', () => {
  it('shows a prefix that fits when the active tab is in it', () => {
    expect(visibleTabs([100, 100, 100, 100], 250, 0)).toEqual([true, true, false, false])
  })
  it('keeps the active tab showing when it is past the fold', () => {
    expect(visibleTabs([100, 100, 100, 100], 250, 3)).toEqual([true, false, false, true])
  })
  it('makes room for a wide active tab', () => {
    expect(visibleTabs([100, 100, 100, 200], 250, 3)).toEqual([false, false, false, true])
  })
  it('shows the active tab even when it alone is wider than the strip', () => {
    expect(visibleTabs([100, 400], 250, 1)).toEqual([false, true])
  })
  it('shows everything that fits', () => {
    expect(visibleTabs([50, 50, 50], 250, 1)).toEqual([true, true, true])
  })
  it('shows the first tab when none is active', () => {
    expect(visibleTabs([400, 100], 250, -1)).toEqual([true, false])
  })
})
