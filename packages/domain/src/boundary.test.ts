import { describe, expect, it } from 'vitest'
import { SheetLines, checkSide, checkSides, sheetPens, type PenSeg } from './boundary.js'

const seg = (x1: number, y1: number, x2: number, y2: number, w = 0.18, o: Partial<PenSeg> = {}): PenSeg => ({ x1, y1, x2, y2, w, dashed: false, rgb: 0, ...o })

/**
 * A room 0..400 x 0..200 pt at 1 pt per inch: a wall drawn as two heavy faces
 * (the room side and 6" beyond), a 24" tile grid in the ceiling pen that stops
 * on the room-side faces, and some thin stuff. Lots of wall pen so it is the wall.
 */
function room(): PenSeg[] {
  const W = 0.7, s: PenSeg[] = []
  for (const [x1, y1, x2, y2] of [[0, 0, 400, 0], [400, 0, 400, 200], [400, 200, 0, 200], [0, 200, 0, 0]] as const) s.push(seg(x1, y1, x2, y2, W))
  for (const [x1, y1, x2, y2] of [[-6, -6, 406, -6], [406, -6, 406, 206], [406, 206, -6, 206], [-6, 206, -6, -6]] as const) s.push(seg(x1, y1, x2, y2, W))
  for (let x = 24; x < 400; x += 24) s.push(seg(x, 0, x, 200))
  for (let y = 24; y < 200; y += 24) s.push(seg(0, y, 400, y))
  s.push(seg(-40, 300, 440, 300, 0.25))   // some lighter pen elsewhere so the ceiling pen is the tile pen
  return s
}
const scope = (inset = 3) => [[{ x: inset, y: inset }, { x: 400 - inset, y: inset }, { x: 400 - inset, y: 200 - inset }, { x: inset, y: 200 - inset }]]

describe('pens', () => {
  it('the heaviest common pen is the wall, the most used lighter one the ceiling', () => {
    const p = sheetPens(room())
    expect(p.wall).toBe(0.7)
    expect(p.ceiling).toBe(0.18)
  })
})

describe('a traced side checked against the architect\'s lines', () => {
  it('a side clicked 3" inside the wall finds the wall face the tiles stop on, and where the side should be', () => {
    const P = new SheetLines(room())
    const c = checkSide({ x: 3, y: 3 }, { x: 397, y: 3 }, scope(), P, 1)
    expect(c.verdict).toBe('verified')
    expect(['pattern ends', 'wall face']).toContain(c.matched!.class)
    expect(Math.abs(c.line![0].y)).toBeLessThan(0.5)
  })
  it('the far face of the wall is not the boundary', () => {
    const P = new SheetLines(room())
    const c = checkSide({ x: 3, y: 3 }, { x: 397, y: 3 }, scope(), P, 1)
    const far = c.lines.find((l) => Math.abs(l.offPt - 9) < 0.5 || Math.abs(l.offPt + 9) < 0.5)
    expect(far?.class).toBe('other')
  })
  it('a side lying on a tile line inside the room is a pattern line, not an edge', () => {
    const P = new SheetLines(room())
    const sc = [[{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 96 }, { x: 0, y: 96 }]]
    const c = checkSide({ x: 400, y: 96 }, { x: 0, y: 96 }, sc, P, 1)
    expect(c.verdict).not.toBe('verified')
  })
  it('a dashed or coloured line is never the boundary', () => {
    const s = [seg(0, 0, 400, 0, 0.7, { dashed: true }), seg(0, 2, 400, 2, 0.7, { rgb: 0xff0000 }), ...room().slice(8)]
    const P = new SheetLines(s)
    const c = checkSide({ x: 3, y: 3 }, { x: 397, y: 3 }, scope(), P, 1)
    expect(c.lines.some((l) => l.class === 'dashed')).toBe(true)
    expect(c.lines.some((l) => l.class === 'markup')).toBe(true)
    expect(c.matched?.class === 'dashed' || c.matched?.class === 'markup').toBe(false)
  })
  it('nothing drawn along a side says so', () => {
    const P = new SheetLines(room())
    const c = checkSide({ x: 3, y: 260 }, { x: 397, y: 260 }, [[{ x: 3, y: 260 }, { x: 397, y: 260 }, { x: 397, y: 280 }, { x: 3, y: 280 }]], P, 1)
    expect(c.verdict).toBe('none')
  })
  it('every side of the room is checked', () => {
    const P = new SheetLines(room())
    const all = checkSides(scope(), P, 1)
    expect(all).toHaveLength(4)
    expect(all.every((c) => c.verdict === 'verified')).toBe(true)
  })
})
