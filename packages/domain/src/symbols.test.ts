import { describe, expect, it } from 'vitest'
import { doorLeaves, hatchedFills, offGrid, throughCentreLines, withoutSymbols, type Stroke } from './symbols.js'

/** maxxit-submittals pipeline/pdfgate/gate._fills on the same strokes (hull corners, sorted). */
const PYTHON: { fpp: number; segs: number[][]; hulls: Array<Array<[number, number]>> } = {"fpp": 0.1111111111111111, "segs": [[100.0, 100.0, 112.72792206135786, 112.72792206135786], [101.59099025766973, 98.40900974233027, 114.31891231902759, 111.13693180368813], [103.18198051533946, 96.81801948466054, 115.90990257669732, 109.5459415460184], [104.77297077300919, 95.22702922699081, 117.50089283436705, 107.95495128834867], [106.36396103067892, 93.63603896932108, 119.09188309203678, 106.36396103067894], [107.95495128834865, 92.04504871165135, 120.68287334970651, 104.7729707730092], [109.54594154601838, 90.45405845398162, 122.27386360737624, 103.18198051533948], [111.13693180368813, 88.86306819631187, 123.86485386504599, 101.59099025766973], [300, 300.0, 309.0, 300.0], [300, 301.8, 309.0, 301.8], [300, 303.6, 309.0, 303.6], [300, 305.4, 309.0, 305.4], [500, 500.0, 545.0, 500.0], [500, 518.0, 545.0, 518.0], [500, 536.0, 545.0, 536.0], [500, 554.0, 545.0, 554.0], [500, 572.0, 545.0, 572.0], [500, 590.0, 545.0, 590.0], [500, 608.0, 545.0, 608.0], [500, 626.0, 545.0, 626.0], [800, 800.0, 845.0, 800.0], [800, 802.25, 845.0, 802.25], [800, 804.5, 845.0, 804.5], [800, 806.75, 845.0, 806.75], [800, 809.0, 845.0, 809.0], [800, 811.25, 845.0, 811.25], [800, 813.5, 845.0, 813.5], [800, 815.75, 845.0, 815.75], [800, 818.0, 845.0, 818.0], [800, 820.25, 845.0, 820.25], [800, 822.5, 845.0, 822.5], [800, 824.75, 845.0, 824.75], [800, 827.0, 845.0, 827.0], [800, 829.25, 845.0, 829.25], [800, 831.5, 845.0, 831.5], [800, 833.75, 845.0, 833.75], [800, 836.0, 845.0, 836.0], [800, 838.25, 845.0, 838.25], [800, 840.5, 845.0, 840.5], [800, 842.75, 845.0, 842.75], [800, 845.0, 845.0, 845.0], [800, 847.25, 845.0, 847.25], [800, 849.5, 845.0, 849.5], [800, 851.75, 845.0, 851.75], [800, 854.0, 845.0, 854.0], [800, 856.25, 845.0, 856.25], [800, 858.5, 845.0, 858.5], [800, 860.75, 845.0, 860.75], [800, 863.0, 845.0, 863.0], [800, 865.25, 845.0, 865.25], [800, 867.5, 845.0, 867.5], [800, 869.75, 845.0, 869.75], [800, 872.0, 845.0, 872.0], [800, 874.25, 845.0, 874.25], [800, 876.5, 845.0, 876.5], [800, 878.75, 845.0, 878.75], [800, 881.0, 845.0, 881.0], [800, 883.25, 845.0, 883.25], [800, 885.5, 845.0, 885.5], [800, 887.75, 845.0, 887.75]], "hulls": [[[100.0, 100.0], [111.136932, 88.863068], [112.727922, 112.727922], [123.864854, 101.59099]]]}
const S = (x1: number, y1: number, x2: number, y2: number): Stroke => ({ x1, y1, x2, y2 })
const strokes: Stroke[] = PYTHON.segs.map(([a, b, c, d]: number[]) => S(a!, b!, c!, d!))
const fpp: number = PYTHON.fpp
const ft = 1 / fpp

describe('symbols over a ceiling', () => {
  it('finds the small hatched fill and nothing else, as the submittal gate does', () => {
    const f = hatchedFills(strokes, fpp)
    expect(f).toHaveLength(PYTHON.hulls.length)
    const want = PYTHON.hulls[0]!
    const hull: Array<[number, number]> = f[0]!.hull.map((p): [number, number] => [p.x, p.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    expect(hull).toHaveLength(want.length)
    hull.forEach((p, i) => { expect(p[0]).toBeCloseTo(want[i]![0], 5); expect(p[1]).toBeCloseTo(want[i]![1], 5) })
    expect(f[0]!.strokes).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
  it('finds a door leaf drawn open at 45 degrees and keeps one square to its wall', () => {
    const wall = S(0, 0, 20 * ft, 0)
    const open45 = S(5 * ft, 0, 5 * ft + 3 * ft * Math.SQRT1_2, 3 * ft * Math.SQRT1_2)
    const square = S(12 * ft, 0, 12 * ft, 3 * ft)
    const loose = S(5 * ft, 8 * ft, 7 * ft, 10 * ft)                 // meets no wall
    const wall2 = S(20 * ft, 0, 20 * ft, 20 * ft), chamfer = S(18 * ft, 0, 20 * ft, 2 * ft)   // a short 45 degree wall between two walls
    expect(doorLeaves([wall, open45, square, loose, wall2, chamfer], fpp)).toEqual([1])
  })
  it('finds strokes across a tile grid', () => {
    const g: Stroke[] = []
    for (let i = 0; i < 6; i++) { g.push(S(0, i * 2 * ft, 10 * ft, i * 2 * ft)); g.push(S(i * 2 * ft, 0, i * 2 * ft, 10 * ft)) }
    g.push(S(2 * ft, 2 * ft, 4 * ft, 4 * ft), S(4 * ft, 2 * ft, 2 * ft, 4 * ft))   // a diffuser's X
    expect(offGrid(g)).toEqual([12, 13])
  })
  it('leaves symbols out of a trace but keeps a drawn arc in the grid pen', () => {
    const g: Stroke[] = []
    for (let i = 0; i < 6; i++) { g.push(S(0, i * 2 * ft, 10 * ft, i * 2 * ft)); g.push(S(i * 2 * ft, 0, i * 2 * ft, 10 * ft)) }
    const arc = Array.from({ length: 13 }, (_, i) => ({ x: 20 * ft + 5 * ft * Math.cos((i / 12) * Math.PI / 2), y: 5 * ft * Math.sin((i / 12) * Math.PI / 2) }))
    for (let i = 0; i < 12; i++) g.push(S(arc[i]!.x, arc[i]!.y, arc[i + 1]!.x, arc[i + 1]!.y))
    g.push(S(2 * ft, 2 * ft, 4 * ft, 4 * ft))
    const r = withoutSymbols(g, fpp, { widths: g.map(() => 0.18), gridPen: 0.18 })
    expect(r.offGrid).toBe(1)
    expect([...r.keep].slice(12, 24).every((k) => k === 1)).toBe(true)
    expect(r.keep[24]).toBe(0)
  })
  describe('centre lines running through (#157)', () => {
    // A 13 x 4 ft column wrap with a grid line down the middle, at 1/8".
    const wrap = [S(100, 100, 217, 100), S(217, 100, 217, 136), S(217, 136, 100, 136), S(100, 136, 100, 100)]
    const dashes = (x: number, y0: number, n: number, long: number, short: number, gap: number) => Array.from({ length: n }, (_, i) => {
      const y = y0 + i * (long + short + 2 * gap)
      return [S(x, y, x, y + long), S(x, y + long + gap, x, y + long + gap + short)]
    }).flat()
    it('leaves out a grid line with a centre-line pen', () => {
      const segs = [...wrap, S(158, 20, 158, 220)]
      expect(throughCentreLines(segs, fpp, [0, 0, 0, 0, 1])).toEqual([{ strokes: [4] }])
      expect(throughCentreLines(segs, fpp)).toEqual([])               // a solid line is a line
      const r = withoutSymbols(segs, fpp, { chain: [0, 0, 0, 0, 1] })
      expect(r.gridLines).toBe(1)
      expect([...r.keep]).toEqual([1, 1, 1, 1, 0])
    })
    it('leaves out a grid line drawn as separate dashes, stroked or filled, at any angle', () => {
      const line = dashes(158, 20, 8, 18, 3, 3)
      expect(throughCentreLines([...wrap, ...line], fpp)[0]!.strokes.sort((a, b) => a - b)).toEqual(line.map((_, i) => 4 + i))
      const filled = line.flatMap((d) => [d, S(d.x1 + 0.6, d.y1, d.x2 + 0.6, d.y2)])
      expect(throughCentreLines([...wrap, ...filled], fpp)[0]!.strokes).toHaveLength(filled.length)
      const turn = (s: Stroke): Stroke => { const c = Math.cos(0.53), n = Math.sin(0.53); return S(s.x1 * c - s.y1 * n, s.x1 * n + s.y1 * c, s.x2 * c - s.y2 * n, s.x2 * n + s.y2 * c) }
      expect(throughCentreLines([...wrap, ...line].map(turn), fpp)[0]!.strokes).toHaveLength(line.length)
    })
    it('keeps a centre line that stops at the walls, plain dashes, and one crossing a single wall', () => {
      expect(throughCentreLines([...wrap, S(158, 100, 158, 136)], fpp, [0, 0, 0, 0, 1])).toEqual([])
      expect(throughCentreLines([...wrap, ...dashes(158, 20, 10, 6, 6, 3)], fpp)).toEqual([])
      const wall = [S(100, 100, 217, 100), S(100, 104, 217, 104)]     // one wall's two faces
      expect(throughCentreLines([...wall, S(158, 20, 158, 220)], fpp, [0, 0, 1])).toEqual([])
    })
  })
})
