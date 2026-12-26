import { describe, expect, it } from 'vitest'
import { detectPattern, linesFromSegments, measurePoints } from './measure.js'

const page = { width: 1000, height: 500 }

describe('measurePoints', () => {
  it('measures a run in feet at the page scale', () => {
    const m = measurePoints([{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.2 }], page, { pageFeetPerPoint: 0.1 })
    expect(m.lengthPoints).toBe(300)
    expect(m.lengthFeet).toBe(30)
    expect(m.length).toBe(`30' - 0"`)
    expect(m.scaleSource).toBe('page')
  })

  it('gives the area of a closed shape', () => {
    const m = measurePoints([{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 0.1, y: 0.2 }, { x: 0, y: 0.2 }], page, { closed: true, pageFeetPerPoint: 0.5 })
    expect(m.areaSquarePoints).toBe(10000)
    expect(m.areaSquareFeet).toBe(2500)
    expect(m.lengthPoints).toBe(400)
  })

  it('uses a scale region over the page scale', () => {
    const regions = [{ id: 'r1', pageId: 'p', label: 'detail', feetPerPoint: 0.01, rect: { x0: 0, y0: 0, x1: 0.5, y1: 0.5 } }]
    const m = measurePoints([{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }], page, { regions, pageFeetPerPoint: 1 })
    expect(m.lengthFeet).toBe(1)
    expect(m.scaleSource).toBe('region')
  })

  it('says points only when there is no scale', () => {
    const m = measurePoints([{ x: 0, y: 0 }, { x: 0.1, y: 0 }], page)
    expect(m.lengthFeet).toBeNull()
    expect(m.scaleSource).toBe('none')
    expect(m.warning).toMatch(/no scale/)
  })
})

describe('linesFromSegments', () => {
  it('lists lines longest first and drops short ones', () => {
    const r = linesFromSegments([0, 0, 0.1, 0, 0, 0, 0.5, 0, 0, 0, 0.001, 0], page, { feetPerPoint: 0.1, minLengthPoints: 5 })
    expect(r.total).toBe(2)
    expect(r.lines[0]!.lengthPoints).toBe(500)
    expect(r.lines[0]!.lengthFeet).toBe(50)
  })
})

describe('get_lines filters', () => {
  const pg = { width: 1000, height: 1000 }
  it('keeps only lines inside the box, by orientation and length, without duplicates', () => {
    const flat = [
      0.1, 0.1, 0.3, 0.1, // horizontal, 200 pt
      0.3, 0.1, 0.1, 0.1, // the same, drawn backwards
      0.1, 0.1, 0.1, 0.3, // vertical
      0.1, 0.5, 0.9, 0.5, // horizontal, crosses out of the box
      0.1, 0.2, 0.12, 0.2, // short
    ]
    const box = { x0: 0, y0: 0, x1: 0.5, y1: 0.4 }
    const r = linesFromSegments(flat, pg, { inside: box, orientation: 'horizontal', minLengthPoints: 50 })
    expect(r.lines).toHaveLength(1)
    expect(r.duplicatesRemoved).toBe(1)
    expect(r.lines[0]).toMatchObject({ x1: 0.1, x2: 0.3, angle: 0 })
    expect(linesFromSegments(flat, pg, { orientation: 'vertical' }).lines).toHaveLength(1)
    expect(linesFromSegments(flat, pg, { maxLengthPoints: 100, dedupe: false }).lines).toHaveLength(1)
    const byY = linesFromSegments(flat, pg, { sort: 'y', dedupe: true }).lines.map((l) => l.y1)
    expect(byY).toEqual([...byY].sort((a, b) => a - b))
  })
  /*
   * The takeoff benchmark (2026-11-25, Brock's bad corner): get_lines handed
   * back lines whose ends lay far outside the box asked about. The geometry
   * read keeps any segment that might touch the box, and a diagonal passing
   * near a corner, or a wall running the length of the sheet, came back whole.
   */
  it('cuts lines to the box and leaves out the ones that only pass near it', () => {
    const box = { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 }
    const flat = [
      0, 0.5, 1, 0.5, // a wall right across the sheet
      0.45, 0.45, 0.55, 0.55, // wholly inside
      0.3, 0.65, 0.65, 0.3, // a diagonal that clips the corner
      0.2, 0.75, 0.75, 0.2, // a diagonal that passes outside the corner: both ends on different sides
    ]
    const r = linesFromSegments(flat, pg, { clipTo: box })
    expect(r.lines).toHaveLength(3)
    for (const l of r.lines) {
      for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]] as const) {
        expect(x).toBeGreaterThanOrEqual(0.4 - 1e-6); expect(x).toBeLessThanOrEqual(0.6 + 1e-6)
        expect(y).toBeGreaterThanOrEqual(0.4 - 1e-6); expect(y).toBeLessThanOrEqual(0.6 + 1e-6)
      }
    }
    const wall = r.lines.find((l) => l.angle === 0)!
    expect(wall).toMatchObject({ x1: 0.4, x2: 0.6, lengthPoints: 200, cut: true })
    expect(r.lines.find((l) => l.angle === 45)!.cut).toBeUndefined()
  })

  it('keeps only lines at an angle', () => {
    const flat = [0, 0, 0.1, 0.1, 0, 0, 0.1, 0, 0.2, 0.2, 0.3, 0.31]
    expect(linesFromSegments(flat, pg, { angle: 45, angleTolerance: 1 }).lines).toHaveLength(1)
    expect(linesFromSegments(flat, pg, { angle: 225, angleTolerance: 3 }).lines).toHaveLength(2)
  })
})

describe('detectPattern', () => {
  const pg = { width: 1000, height: 1000 }
  it('reads spacing, member length, runs and rows from parallel members', () => {
    // 6 horizontal baffles 60 pt apart, two 200 pt members end to end on each line, each drawn with two faces 4 pt apart.
    const flat: number[] = []
    for (let i = 0; i < 6; i++) {
      const y = (100 + i * 60) / 1000
      for (const face of [0, 0.004]) {
        flat.push(0.1, y + face, 0.3, y + face)
        flat.push(0.31, y + face, 0.51, y + face)
      }
    }
    const r = detectPattern(flat, pg, { feetPerPoint: 0.1 })
    if ('error' in r) throw new Error(r.error)
    expect(r.direction).toBe('horizontal')
    expect(r.runs).toBe(6)
    expect(r.rows).toBe(2)
    expect(r.spacingPoints).toBeCloseTo(60, 1)
    expect(r.spacingFeet).toBeCloseTo(6, 2)
    expect(r.memberLengthPoints).toBeCloseTo(200, 1)
    expect(r.regularity).toBe(1)
  })

  it('tells beams from slabs when they are drawn differently (NOIC L7 breakroom)', () => {
    // 24 members 12 pt apart: every 4th a beam drawn as two faces 2.1 pt apart, slabs one line between.
    const flat: number[] = []
    for (let i = 0; i < 24; i++) {
      const y = 100 + i * 12
      if (i % 4 === 0) {
        flat.push(0.1, (y - 1.05) / 1000, 0.5, (y - 1.05) / 1000)
        flat.push(0.1, (y + 1.05) / 1000, 0.5, (y + 1.05) / 1000)
      } else flat.push(0.1, y / 1000, 0.5, y / 1000)
    }
    const r = detectPattern(flat, pg, { feetPerPoint: 0.1 })
    if ('error' in r) throw new Error(r.error)
    expect(r.runs).toBe(24)
    expect(r.spacingPoints).toBeCloseTo(12, 1)
    expect(r.memberTypes).toHaveLength(2)
    expect(r.memberTypes[0]).toMatchObject({ type: 'A', drawnAs: 'one line', count: 18 })
    expect(r.memberTypes[1]).toMatchObject({ type: 'B', drawnAs: 'faces', count: 6 })
    expect(r.memberTypes[1]!.faceWidthPoints).toBeCloseTo(2.1, 1)
    expect(r.repeat).toMatchObject({ every: 4, pattern: 'BAAA' })
  })

  it('reports one kind for a uniform field', () => {
    const flat: number[] = []
    for (let i = 0; i < 8; i++) flat.push(0.1, (100 + i * 20) / 1000, 0.5, (100 + i * 20) / 1000)
    const r = detectPattern(flat, pg, { feetPerPoint: 0.1 })
    if ('error' in r) throw new Error(r.error)
    expect(r.memberTypes).toHaveLength(1)
    expect(r.repeat).toBeUndefined()
    expect(r.spacingPoints).toBeCloseTo(20, 1)
  })

  it('counts baffles drawn as two faces once, with lights and sprinkler lines between (bug 2026-11-27)', () => {
    // 56 vertical baffles 13 pt apart (13 1/2" at the sheet scale), each two faces 1.9 pt apart and 400 pt long.
    // Between them: light fixtures (two short lines 0.6 pt apart) in most bays, and a sprinkler branch line every 3rd bay.
    const flat: number[] = []
    for (let i = 0; i < 56; i++) {
      const x = 100 + i * 13
      flat.push((x - 0.95) / 1000, 0.1, (x - 0.95) / 1000, 0.5)
      flat.push((x + 0.95) / 1000, 0.1, (x + 0.95) / 1000, 0.5)
      if (i < 55 && i % 4 !== 3) {
        for (const off of [4.7, 5.3]) flat.push((x + off) / 1000, (150 + (i % 5) * 40) / 1000, (x + off) / 1000, (174 + (i % 5) * 40) / 1000)
      }
      if (i < 55 && i % 3 === 1) flat.push((x + 8.5) / 1000, 0.12, (x + 8.5) / 1000, 0.46)
    }
    const r = detectPattern(flat, pg, { feetPerPoint: 13.5 / 12 / 13 })
    if ('error' in r) throw new Error(r.error)
    expect(r.direction).toBe('vertical')
    expect(r.runs).toBe(56)
    expect(r.spacingPoints).toBeCloseTo(13, 1)
    expect(r.spacing).toBe(`1' - 1 1/2"`)
    expect(r.ignoredLines).toBeGreaterThan(0)
    expect(r.memberTypes[0]).toMatchObject({ drawnAs: 'faces' })
  })

  /*
   * Wall fins drawn as 75 x 130 mm boxes at 150 mm on centre (issue #282).
   * At 1:100 the sides are under 4 pt and only the wall was read; at 1:50 a
   * fin is as wide as the gap beside it, so 40 fins read as 80 members.
   */
  describe('members drawn as boxes', () => {
    const MM = 72 / 25.4
    const fins = (scale: number, opts: { n?: number; w?: number; d?: number; oc?: number; skip?: number[]; turn?: number; y?: number } = {}) => {
      const { n = 40, w = 75, d = 130, oc = 150, skip = [], turn = 0, y = 300 } = opts
      const k = MM / scale, c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180)
      const out: number[] = []
      for (let i = 0; i < n; i++) {
        if (skip.includes(i)) continue
        const x0 = i * oc * k
        const at = ([[0, 0], [w, 0], [w, d], [0, d]] as const).map(([dx, dy]) => {
          const x = x0 + dx * k, yy = dy * k
          return [(200 + x * c - yy * s) / 1000, (y + x * s + yy * c) / 1000] as const
        })
        at.forEach((p, j) => out.push(...p, ...at[(j + 1) % 4]!))
      }
      return out
    }
    const line = (x1: number, y1: number, x2: number, y2: number) => [x1 / 1000, y1 / 1000, x2 / 1000, y2 / 1000]
    const wall = [...line(190, 290, 620, 290), ...line(190, 294, 620, 294), ...line(190, 299.4, 620, 299.4), ...line(192, 290, 192, 299), ...line(236, 290, 236, 299), ...line(371, 290, 371, 299)]
    const read = (flat: number[], scale: number) => {
      const r = detectPattern(flat, pg, { feetPerPoint: (scale / MM) / 304.8 })
      if ('error' in r) throw new Error(r.error)
      return r
    }

    for (const scale of [100, 50]) {
      for (const [name, around] of [['alone', []], ['along a wall', wall]] as const) {
        it(`counts fins at 1:${scale}, ${name}`, () => {
          const r = read([...fins(scale), ...around], scale)
          expect(r).toMatchObject({ direction: 'vertical', runs: 40, rows: 1, members: 40, regularity: 1 })
          expect(r.spacingFeet).toBeCloseTo(150 / 304.8, 2)
          expect(r.memberTypes).toHaveLength(1)
          expect(r.memberTypes[0]).toMatchObject({ drawnAs: 'boxes', count: 40 })
          expect(r.memberTypes[0]!.faceWidthFeet).toBeCloseTo(75 / 304.8, 2)
          expect(r.memberLengthFeet).toBeCloseTo(130 / 304.8, 2)
        })
      }
    }

    it('leaves out the fins missing at a door, and reads a turned wall', () => {
      expect(read([...fins(100, { skip: [10, 11, 12] }), ...wall], 100)).toMatchObject({ members: 37 })
      const turned = read(fins(100, { turn: 30 }), 100)
      expect(turned).toMatchObject({ direction: 120, runs: 40, rows: 1 })
      expect(turned.spacingFeet).toBeCloseTo(150 / 304.8, 2)
    })

    it('counts two rows of fins as rows', () => {
      expect(read([...fins(100), ...fins(100, { y: 340 })], 100)).toMatchObject({ runs: 40, rows: 2, members: 80 })
    })

    it('does not take butted tiles, or lights in an uneven baffle field, for members', () => {
      const tiles = detectPattern(fins(100, { w: 150, d: 150 }), pg)
      if (!('error' in tiles)) expect(tiles.memberTypes.some((t) => t.drawnAs === 'boxes')).toBe(false)
      const baffles: number[] = []
      let x = 200
      for (let i = 0; i < 40; i++) { x += [7, 11, 16, 9, 13][i % 5]!; baffles.push(...line(x, 100, x, 500)) }
      const lights = fins(100, { n: 6, w: 600, d: 1200, oc: 2400 })
      expect(read([...baffles, ...lights], 100).memberTypes.some((t) => t.drawnAs === 'boxes')).toBe(false)
    })
  })
})

describe('a line drawn in short pieces (#161)', () => {
  const pg = { width: 1000, height: 1000 }
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 }
  const row = (n: number, step: number, dash: number, y = 0.4) => Array.from({ length: n }, (_, i) => [0.1 + i * step, y, 0.1 + i * step + dash, y]).flat()
  it('is found by its whole length', () => {
    const flat = row(12, 0.02, 0.02)
    expect(linesFromSegments(flat, pg, { minLengthPoints: 45 }).total).toBe(0)
    const r = linesFromSegments(flat, pg, { minLengthPoints: 45, joinPieces: box })
    expect(r.lines).toHaveLength(1)
    expect(r.lines[0]).toMatchObject({ x1: 0.1, x2: 0.34, lengthPoints: 240, angle: 0 })
    expect(r.lines[0]!.cut).toBeUndefined()
  })
  it('is found when drawn backwards, out of order, on a slant, or as the two sides of a filled line', () => {
    const slant = Array.from({ length: 12 }, (_, i) => 11 - i).flatMap((i) => [0.1 + (i + 1) * 0.02, 0.1 + (i + 1) * 0.011, 0.1 + i * 0.02, 0.1 + i * 0.011])
    expect(linesFromSegments(slant, pg, { minLengthPoints: 45, joinPieces: box }).lines).toHaveLength(1)
    const filled = [...row(12, 0.02, 0.02), ...row(12, 0.02, 0.02, 0.4004)]
    expect(linesFromSegments(filled, pg, { minLengthPoints: 45, joinPieces: box }).lines).toHaveLength(1)
  })
  it('leaves dashes, curves and pieces already long enough as drawn', () => {
    expect(linesFromSegments(row(12, 0.02, 0.014), pg, { minLengthPoints: 45, joinPieces: box }).total).toBe(0)
    const arc = Array.from({ length: 24 }, (_, i) => [i, i + 1].flatMap((k) => { const a = (k / 24) * Math.PI / 2; return [0.5 + 0.2 * Math.cos(a), 0.5 + 0.2 * Math.sin(a)] })).flat()
    expect(linesFromSegments(arc, pg, { minLengthPoints: 45, joinPieces: box }).total).toBe(0)
    expect(linesFromSegments(row(3, 0.05, 0.05), pg, { minLengthPoints: 45, joinPieces: box }).total).toBe(3)
  })
  it('says so when the joined line runs past the box that was read', () => {
    const r = linesFromSegments(row(12, 0.02, 0.02), pg, { minLengthPoints: 45, joinPieces: { x0: 0, y0: 0, x1: 0.3, y1: 1 } })
    expect(r.lines[0]!.cut).toBe(true)
  })
})
