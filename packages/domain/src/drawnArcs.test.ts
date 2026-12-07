import { describe, expect, it } from 'vitest'
import { drawnArcs, fitCircle, snapCurve } from './drawnArcs.js'
import type { Point } from './geometry.js'

type Seg = [Point, Point]
const P = (x: number, y: number): Point => ({ x, y })

/** Room 0..400 x 0..300 pt whose top-right corner is a quarter arc (centre 300,200, r 100) drawn as 24 chords, plus a 3 pt bubble. */
function architect(): Seg[] {
  const s: Seg[] = [[P(0, 0), P(400, 0)], [P(400, 0), P(400, 200)], [P(300, 300), P(0, 300)], [P(0, 300), P(0, 0)]]
  const arc = Array.from({ length: 25 }, (_, i) => P(300 + 100 * Math.cos((Math.PI / 2) * (i / 24)), 200 + 100 * Math.sin((Math.PI / 2) * (i / 24))))
  for (let i = 0; i < 24; i++) s.push([arc[i]!, arc[i + 1]!])
  for (let t = 0; t < 16; t++) s.push([P(50 + 3 * Math.cos((t * Math.PI) / 8), 50 + 3 * Math.sin((t * Math.PI) / 8)), P(50 + 3 * Math.cos(((t + 1) * Math.PI) / 8), 50 + 3 * Math.sin(((t + 1) * Math.PI) / 8))])
  return s
}
const MIN_R = (6 * 72) / 48
const CLICK = [P(2, 1), P(398, 2), P(399, 198), P(372, 268), P(301, 298), P(1, 299)]
/** maxxit-submittals pipeline/pdfplan.snap_curve on the same case (rounded to 1e-6). */
const PYTHON: Array<[number, number]> = [[398.99111, 2.002503], [399.998698, 199.489803], [399.661833, 208.216998], [398.564773, 216.881516], [396.715886, 225.417266], [394.129275, 233.75914], [390.824671, 241.843507], [386.82728, 249.608704], [382.167592, 256.995498], [376.881152, 263.947545], [371.008282, 270.411817], [364.593779, 276.339005], [357.686571, 281.6839], [350.339346, 286.405731], [342.608144, 290.468481], [334.551939, 293.841161], [326.232181, 296.498045], [317.71233, 298.418867], [309.057375, 299.588975], [300.333331, 299.999444], [0.993298, 300.997245], [2.0, 1.0]]

describe('drawn arcs', () => {
  it('fits a circle through points on it', () => {
    const c = fitCircle([P(10, 0), P(0, 10), P(-10, 0), P(0, -10)])!
    expect(c.cx).toBeCloseTo(0, 9); expect(c.cy).toBeCloseTo(0, 9); expect(c.r).toBeCloseTo(10, 9)
  })
  it('finds the architect arc from its chords and leaves the bubble', () => {
    const a = drawnArcs(architect(), MIN_R)
    expect(a).toHaveLength(1)
    expect(a[0]!.cx).toBeCloseTo(300, 6); expect(a[0]!.cy).toBeCloseTo(200, 6); expect(a[0]!.r).toBeCloseTo(100, 6)
    expect((a[0]!.sweep * 180) / Math.PI).toBeCloseTo(90, 6)
  })
  it('finds an arc whose chords are broken by pattern lines', () => {
    const s = architect()
    for (let i = 4; i < 28; i += 3) { const [a] = s[i]!; s.push([a, P(a.x - 40, a.y - 40)]) }
    const a = drawnArcs(s, MIN_R)
    expect(a.some((x) => Math.abs(x.r - 100) < 0.5)).toBe(true)
  })
  it('puts the clicked facets on the arc, as the submittal pipeline does', () => {
    const out = snapCurve(CLICK, drawnArcs(architect(), MIN_R), 8)
    expect(out.points).toHaveLength(PYTHON.length)
    out.points.forEach((p, i) => { expect(p.x).toBeCloseTo(PYTHON[i]![0], 5); expect(p.y).toBeCloseTo(PYTHON[i]![1], 5) })
    expect(out.arcs).toHaveLength(1)
    expect(out.arcs[0]!.r).toBeCloseTo(100, 6)
    expect(Math.abs(out.arcs[0]!.sweepDeg)).toBeCloseTo(90, 0)
    expect(out.arcs[0]!.length).toBeCloseTo(50 * Math.PI, 0)
  })
  it('leaves a curve alone when no arc is near', () => {
    const far = CLICK.map((p) => P(p.x + 500, p.y))
    expect(snapCurve(far, drawnArcs(architect(), MIN_R), 8).points).toEqual(far)
  })
})

describe('curves made simple', () => {
  const arcPts = (cx: number, cy: number, r: number, a0: number, a1: number, k: number) => Array.from({ length: k + 1 }, (_, i) => P(cx + r * Math.cos(a0 + ((a1 - a0) * i) / k), cy + r * Math.sin(a0 + ((a1 - a0) * i) / k)))
  it('makes two arcs of nearly one radius one arc, and says so', async () => {
    const { simplifyCurves } = await import('./drawnArcs.js')
    // Square room whose top-right corner is two arcs, R100 then R100.4 about nearly the same centre.
    const A = arcPts(300, 200, 100, 0, Math.PI / 4, 9), B = arcPts(300, 200, 100.3, Math.PI / 4, Math.PI / 2, 9).slice(1)
    const ring = [P(0, 0), P(400, 0), ...A.map((p) => P(p.x, p.y)), ...B, P(0, 300)].map((p) => p)
    ring.splice(2, 0)
    const drawn = [{ cx: 300, cy: 200, r: 100 }, { cx: 300, cy: 200, r: 100.3 }]
    const out = simplifyCurves([P(0, 0), P(400, 0), P(400, 200), ...A.slice(1), ...B, P(0, 300)], drawn, 0.5)
    expect(out.simplified).toHaveLength(1)
    expect(out.simplified[0]!.arcsMerged).toBe(2)
    expect(out.simplified[0]!.maxDeviation).toBeLessThan(0.5)
    expect(Math.abs(out.simplified[0]!.sweepDeg)).toBeCloseTo(90, 0)
  })
  it('keeps two arcs that one arc cannot follow, and a reverse curve', async () => {
    const { simplifyCurves } = await import('./drawnArcs.js')
    const A = arcPts(300, 200, 100, 0, Math.PI / 4, 9), B = arcPts(300 + 50 * Math.SQRT1_2, 200 + 50 * Math.SQRT1_2, 50, Math.PI / 4, Math.PI / 2, 9).slice(1)
    const drawn = [{ cx: 300, cy: 200, r: 100 }, { cx: 300 + 50 * Math.SQRT1_2, cy: 200 + 50 * Math.SQRT1_2, r: 50 }]
    expect(simplifyCurves([P(0, 0), P(400, 0), P(400, 200), ...A.slice(1), ...B, P(0, 400)], drawn, 0.5).simplified).toHaveLength(0)
  })
  it('turns facets nobody drew as an arc into one arc when they sit on one', async () => {
    const { simplifyCurves } = await import('./drawnArcs.js')
    const F = arcPts(300, 200, 100, 0, Math.PI / 2, 6)        // 15 degree facets: chord sag 0.86, middles off by that
    const out = simplifyCurves([P(0, 0), P(400, 0), ...F, P(0, 300)], [], 1)
    expect(out.simplified).toHaveLength(1)
    expect(out.simplified[0]!.faceted).toBe(true)
    expect(out.simplified[0]!.radius).toBeCloseTo(100, 3)
    expect(simplifyCurves([P(0, 0), P(400, 0), ...F, P(0, 300)], [], 0.5).simplified).toHaveLength(0)   // too coarse for half an inch
  })
})
