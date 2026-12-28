import { describe, expect, it } from 'vitest'
import { checkedPairs, dimInches, gridBubbles, gridScale, stretchedScale, tileScale } from './sheetScale.js'
import type { PenSeg, SheetWord } from './boundary.js'

/** maxxit-submittals pipeline/pdfplan.checked_pairs, grid_scale and tile_scale on the same sheet. */
const PYTHON: { pairs: Array<[string, string, number]>; grid: number; tile: [number, number]; scale: number } = {"pairs": [["A", "B", 1.309090909090909], ["B", "C", 1.309090909090909], ["C", "D", 1.309090909090909], ["1", "2", 1.309090909090909], ["2", "3", 1.309090909090909]], "grid": 1.309090909090909, "tile": [1.30718954248366, 30], "scale": 1.3333333333333333}

const GRIDS: Array<[string, number, number]> = [['A', 100, 50], ['B', 375, 50], ['C', 650, 50], ['D', 925, 50], ['1', 40, 120], ['2', 40, 395], ['3', 40, 670]]
const word = (text: string, x0: number, y0: number, x1: number, y1: number): SheetWord => ({ text, x0, y0, x1, y1 })
const DIMS: SheetWord[] = [word("30'-0\"", 230, 70, 245, 78), word("30'-0\"", 505, 70, 520, 78), word("30'-0\"", 780, 70, 795, 78), word("30'-0\"", 55, 250, 70, 258), word('9144', 55, 525, 75, 533), word('A-101', 400, 400, 420, 408)]
const seg = (x1: number, y1: number, x2: number, y2: number, w = 0.25): PenSeg => ({ x1, y1, x2, y2, w, dashed: false, rgb: 0 })

/** Each bubble a 10 pt ring of 24 chords with its label at the centre. */
function bubbles(): { segs: PenSeg[]; words: SheetWord[] } {
  const segs: PenSeg[] = [], words: SheetWord[] = []
  for (const [label, x, y] of GRIDS) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 2 * Math.PI, b = ((i + 1) / 24) * 2 * Math.PI
      segs.push(seg(x + 10 * Math.cos(a), y + 10 * Math.sin(a), x + 10 * Math.cos(b), y + 10 * Math.sin(b)))
    }
    words.push(word(label, x - 3, y - 4, x + 3, y + 4))
  }
  return { segs, words }
}

describe('sheet scale', () => {
  it('reads grid dimensions', () => {
    expect(dimInches("30'-0\"")).toBe(360)
    expect(dimInches("24'-6 1/2\"")).toBe(294.5)
    expect(dimInches('9144')).toBeCloseTo(360, 6)
    expect(dimInches('A-101')).toBeNull()
  })
  it('finds grid bubbles drawn as chords, with their axis', () => {
    const { segs, words } = bubbles()
    const g = gridBubbles(segs, [...words, word('B', 600, 600, 606, 608)])   // a letter with no ring is not a bubble
    expect(g.map((b) => [b.label, b.axis])).toEqual(GRIDS.map(([l]) => [l, /\d/.test(l) ? 'y' : 'x']))
    for (const b of g) { const [, x, y] = GRIDS.find(([l]) => l === b.label)!; expect(b.x).toBeCloseTo(x, 6); expect(b.y).toBeCloseTo(y, 6) }
  })
  it('checks the scale against the dimensions between bubbles, as the submittal pipeline does', () => {
    const { segs, words } = bubbles()
    const pairs = checkedPairs(gridBubbles(segs, words), DIMS)
    expect(pairs.map((p) => [p.a, p.b, p.inchesPerPoint])).toEqual(PYTHON.pairs.map(([a, b, k]) => [a, b, expect.closeTo(k, 9)]))
    expect(gridScale(pairs)!.inchesPerPoint).toBeCloseTo(PYTHON.grid, 9)
  })
  it('checks the scale against the tile grid drawn in a ceiling, as the submittal pipeline does', () => {
    const step = (24 * 1.02) / PYTHON.scale, segs: PenSeg[] = []
    for (let i = 0; i < 16; i++) segs.push(seg(200, 200 + i * step, 200 + 15 * step, 200 + i * step, 0.18))
    for (let i = 0; i < 16; i++) segs.push(seg(200 + i * step, 200, 200 + i * step, 200 + 15 * step, 0.18))
    const region = [{ x: 197, y: 197 }, { x: 203 + 15 * step, y: 197 }, { x: 203 + 15 * step, y: 203 + 15 * step }, { x: 197, y: 203 + 15 * step }]
    const t = tileScale(segs, 0.18, [region], PYTHON.scale)!
    expect(t.inchesPerPoint).toBeCloseTo(PYTHON.tile[0], 9)
    expect(t.gaps).toBe(PYTHON.tile[1])
    expect(tileScale(segs, 0.18, [region], 24 / step)).toBeNull()        // tiles 24" apart: the scale is right
  })
  it('finds the agreeing grid dimensions among unrelated numbers between the bubbles (#283)', () => {
    const at = (a: string, b: string, inchesPerPoint: number) => ({ a, b, written: '', inchesPerPoint })
    const k = 3.937                                            // 1:100 in inches per point
    const noise = [0.41, 0.52, 0.11, 0.73, 0.29, 0.95, 0.66].map((x, i) => at(String(i), String(i + 1), x))
    const g = gridScale([...noise, at('1', '2', k), at('2', '3', k * 1.002), at('A', 'B', k * 0.999)])!
    expect(g.pairs).toBe(3)
    expect(g.inchesPerPoint).toBeCloseTo(k * (1 + 1.002 + 0.999) / 3, 9)
    expect(gridScale([...noise, at('1', '2', k)])).toBeNull()      // one dimension alone is not the architect's scale
  })
  it('a label drawn twice along one row is a tag in a ring, not a grid line (#286)', () => {
    const b = (label: string, x: number) => ({ label, axis: 'x' as const, x, y: 50 })
    const grids = [b('A', 100), b('04', 170), b('04', 300), b('B', 375), b('C', 650)]
    const words = [word("10'-0\"", 228, 70, 242, 78), word("30'-0\"", 505, 70, 520, 78)]
    expect(checkedPairs(grids, words).map((p) => `${p.a}-${p.b} ${p.written}`)).toEqual(["A-B 10'-0\"", "B-C 30'-0\""])
  })
  it('says when a sheet is stretched one way, and only then (#211)', () => {
    const at = (axis: 'x' | 'y', inchesPerPoint: number) => ({ a: '1', b: '2', written: '', inchesPerPoint, axis })
    const across = 0.1347 * 12, up = 0.13366 * 12              // the report's own two readings
    const s = stretchedScale([at('x', across), at('x', across * 1.001), at('y', up), at('y', up * 0.999)])!
    expect(s.x).toBeGreaterThan(s.y)
    expect(s.percent).toBeCloseTo(0.88, 1)
    expect(stretchedScale([at('x', across), at('x', across), at('y', across * 1.002), at('y', across)])).toBeNull()   // rounding
    expect(stretchedScale([at('x', across), at('x', across), at('y', up)])).toBeNull()                               // one dimension is not enough
    expect(stretchedScale([at('x', across), at('x', across), at('y', 0.4), at('y', 0.4)])).toBeNull()                // room numbers that agree
  })
  it('reads the two ways off a sheet whose bays are drawn stretched across (#211)', () => {
    const b = (label: string, axis: 'x' | 'y', x: number, y: number) => ({ label, axis, x, y })
    // 30' bays: 272.5 pt across the page, 275 pt up it.
    const grids = [b('A', 'x', 100, 50), b('B', 'x', 372.5, 50), b('C', 'x', 645, 50), b('1', 'y', 40, 120), b('2', 'y', 40, 395), b('3', 'y', 40, 670)]
    const words = [word("30'-0\"", 229, 70, 244, 78), word("30'-0\"", 501, 70, 516, 78), word("30'-0\"", 55, 253, 70, 261), word("30'-0\"", 55, 528, 70, 536)]
    const s = stretchedScale(checkedPairs(grids, words))!
    expect(s.x).toBeCloseTo(360 / 272.5, 9)
    expect(s.y).toBeCloseTo(360 / 275, 9)
    expect(s.percent).toBeCloseTo(0.92, 2)
  })
})
