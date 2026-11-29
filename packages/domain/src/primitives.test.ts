import { describe, expect, it } from 'vitest'
import {
  checkPrimitiveDefinition, drawPrimitiveArea, formatPieceLength, GENERATORS, layoutPrimitive, OPEN_CELL_EXAMPLE, PRIMITIVE_EXAMPLES, splitRun,
  type PrimitiveGroup, type ScopePrimitive,
} from './primitives.js'

/**
 * 700 Bay St., Toronto (Maxxit PR 254209, SC-1): Aaron's acceptance test.
 * Three 18'x12' islands and one 15'x12', 6"x2" members, at 1:50.
 */
const FPP = 50 / 72 / 12 // feet per PDF point at 1:50
const island = (id: string, x0: number, y0: number, lengthIn: number, widthIn: number): PrimitiveGroup => {
  const L = lengthIn / 12 / FPP, W = widthIn / 12 / FPP
  return {
    pageId: 'ID-202', markupId: id, feetPerPoint: FPP, direction: { x: 1, y: 0 },
    region: [[{ x: x0, y: y0 }, { x: x0 + L, y: y0 }, { x: x0 + L, y: y0 + W }, { x: x0, y: y0 + W }]],
  }
}
const islands = [island('i1', 100, 100, 216, 144), island('i2', 500, 100, 216, 144), island('i3', 100, 400, 216, 144), island('i4', 500, 400, 180, 144)]

function bay(extra: Partial<ScopePrimitive> = {}, params: Record<string, unknown> = {}): ScopePrimitive {
  const check = checkPrimitiveDefinition(OPEN_CELL_EXAMPLE)
  if (!check.ok) throw new Error(check.errors.join('; '))
  return {
    definition: check.definition,
    parameters: { mainPositions: [8.875, 42.75, 103.25, 135.125], crossPositions: [8.875, 40.75, 108, 175.25, 207.125], ...params },
    areas: { i4: { crossPositions: [8.875, 40.75, 90, 139.25, 171.125] } },
    ...extra,
  }
}

describe('Parallel Open Cell primitive', () => {
  it('formats lengths as the shop writes them', () => {
    expect(formatPieceLength(108)).toBe("9'-0")
    expect(formatPieceLength(106)).toBe("8'-10")
    expect(formatPieceLength(58.5)).toBe('58-1/2in')
    expect(formatPieceLength(5.875)).toBe('5-7/8in')
    expect(splitRun(212, 120, 'centred')).toEqual([106, 106])
    expect(splitRun(212, 120, 'from origin')).toEqual([120, 92])
  })

  it('gives exactly the 700 Bay cut list from one scope, island 4 overriding crossPositions', () => {
    const out = layoutPrimitive(bay(), islands)
    expect(out.blockers).toEqual([])
    expect(Object.fromEntries(out.skus.map((s) => [s.sku, s.count]))).toEqual({
      "Frame main 9'-0 mitre 1 end": 12,
      "Frame main 7'-6 mitre 1 end": 4,
      "Frame end 6'-0 mitre 1 end": 16,
      "Main 8'-10": 24,
      "Main 7'-4": 8,
      'Cross 58-1/2in': 20,
      'Cross 31-7/8in': 20,
      'Cross 29-7/8in': 20,
      'Cross 5-7/8in': 40,
    })
    expect(out.skus).toHaveLength(9)
    expect(out.totalPieces).toBe(164)
    expect(out.totalLinearFeet).toBeGreaterThan(715)
    expect(out.totalLinearFeet).toBeLessThan(735)
    const hw = Object.fromEntries(out.hardware.map((h) => [h.key, h.qty]))
    expect(hw).toEqual({ seams: 32, crossings: 168, 'mitred-corners': 16 })
    expect(out.skus.find((s) => s.sku === "Main 8'-10")).toMatchObject({ lengthInches: 106, linearFeet: 212 })
  })

  it('is parametric: maxPiece 144 makes the 12\' frame ends single pieces mitred both ends, and fewer seams', () => {
    const out = layoutPrimitive(bay({}, { maxPiece: 144 }), islands)
    const by = Object.fromEntries(out.skus.map((s) => [s.sku, s.count]))
    expect(by["Frame end 12'-0 mitre 2 ends"]).toBe(8)
    expect(by["Frame end 6'-0 mitre 1 end"]).toBeUndefined()
    expect(out.hardware.find((h) => h.key === 'seams')!.qty).toBe(24)
  })

  it('takes the exact size from an area, and counts hangers when given a spacing', () => {
    const drawnOff = [island('a', 0, 0, 216.3, 143.8)]
    const p = bay({ areas: {} }, { hangerSpacing: 48 })
    const out = layoutPrimitive(p, drawnOff)
    expect(out.areas[0]!.used).toEqual({ length: 216, width: 144 })
    // 2 frame mains of 216 (6 each) + 4 mains of 212 (6 each)
    expect(out.hardware.find((h) => h.key === 'hangers')!.qty).toBe(36)
  })

  it('names the field and the reason when something is wrong', () => {
    const bad = checkPrimitiveDefinition({ name: 'x', generator: 'parallel_open_cell', parameters: { maxPeice: 120, frame: { default: 'round' } } })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.errors.join('\n')).toMatch(/parameters\.maxPeice: not a parameter/)
      expect(bad.errors.join('\n')).toMatch(/parameters\.frame\.default: "round" is not one of none, square, mitred/)
    }
    const missing = layoutPrimitive({ ...bay(), parameters: {} }, islands.slice(0, 1))
    expect(missing.blockers[0]).toMatch(/^parameters\.mainPositions: required/)
    const outside = layoutPrimitive(bay({ areas: { i1: { mainPositions: [8.875, 143] } } }), islands.slice(0, 1))
    expect(outside.blockers[0]).toMatch(/area i1: mainPositions\[1\]: 143 in puts the member outside the frame/)
    expect(checkPrimitiveDefinition({ name: 'x', generator: 'grid' }).ok).toBe(false)
  })

  it('refuses an area that is not a rectangle square to the mains', () => {
    const tri: PrimitiveGroup = { ...islands[0]!, region: [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }]] }
    expect(layoutPrimitive(bay({ areas: {} }), [tri]).blockers[0]).toMatch(/not a rectangle/)
  })

  it('runs mains top to bottom at 90 degrees, positions from the left', () => {
    const tall: PrimitiveGroup = { ...island('t', 0, 0, 144, 216), direction: { x: 0, y: 1 } }
    const out = layoutPrimitive(bay({ areas: {} }), [tall])
    expect(out.blockers).toEqual([])
    expect(out.totalPieces).toBe(41)
    expect(out.areas[0]!.used).toEqual({ length: 216, width: 144 })
  })

  it('draws one island for the viewer: its pieces, seams and hangers in its own frame', () => {
    const d = drawPrimitiveArea(bay({}, { hangerSpacing: 48 }), 'i4', { length: 180, width: 144 })
    expect(d.errors).toEqual([])
    expect(d.pieces).toHaveLength(41)
    const layout = layoutPrimitive(bay({ areas: { i4: bay().areas!['i4']! } }, { hangerSpacing: 48 }), [islands[3]!])
    expect(d.seams).toHaveLength(layout.hardware.find((h) => h.key === 'seams')!.qty)
    expect(d.hangers).toHaveLength(layout.hardware.find((h) => h.key === 'hangers')!.qty)
    // Every hanger sits on a member, inside the island.
    for (const [a, c] of d.hangers) { expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThanOrEqual(180); expect(c).toBeLessThanOrEqual(144) }
    // Hangers pulled in from the ends: same spacing rule, none at the very end.
    const inset = drawPrimitiveArea(bay({}, { hangerSpacing: 48, hangerFromEnd: 6 }), 'i4', { length: 180, width: 144 })
    expect(inset.hangers.some(([a]) => a === 0)).toBe(false)
    expect(inset.hangers.some(([a]) => Math.abs(a - 6) < 1e-9)).toBe(true)
    // Without a size, one that holds every centreline.
    const typical = drawPrimitiveArea(bay({ areas: {} }), null)
    expect(typical.length).toBeCloseTo(207.125 + 8.875)
    expect(typical.errors).toEqual([])
  })
})

/** A library primitive from its worked example, with scope values. */
function example(id: string, parameters: Record<string, unknown> = {}): ScopePrimitive {
  const check = checkPrimitiveDefinition(PRIMITIVE_EXAMPLES[id])
  if (!check.ok) throw new Error(check.errors.join('; '))
  return { definition: check.definition, parameters }
}
const cutList = (prim: ScopePrimitive, group: PrimitiveGroup) => {
  const laid = layoutPrimitive(prim, [group])
  return { laid, skus: Object.fromEntries(laid.skus.map((s) => [s.sku, s.count])), hw: Object.fromEntries(laid.hardware.map((h) => [h.key, h.qty])) }
}

describe('more primitives: baffles, planks, a lay-in grid', () => {
  it('every generator has an example that saves, a typical island and facts for the viewer', () => {
    for (const id of Object.keys(GENERATORS)) {
      const d = drawPrimitiveArea(example(id, id === 'parallel_open_cell' ? { mainPositions: [24], crossPositions: [24] } : {}), null)
      expect(d.errors, id).toEqual([])
      expect(d.pieces.length, id).toBeGreaterThan(0)
      const facts = GENERATORS[id]!.facts(d.values, d)
      expect(facts.components.length, id).toBeGreaterThan(3)
      expect(facts.suspension.map(([k]) => k), id).toContain('Hanger spacing (max)')
      for (const p of d.pieces) expect(GENERATORS[id]!.look[p.family], `${id} ${p.family}`).toBeDefined()
    }
  })

  it('linear baffles: centred at 12" OC, 20\' lines in two 10\' pieces, every piece on its own hangers', () => {
    const { laid, skus, hw } = cutList(example('linear_baffle', { hangerSpacing: 48 }), island('b', 0, 0, 240, 120))
    expect(laid.blockers).toEqual([])
    expect(skus).toEqual({ "Baffle 10'-0": 20 })
    expect(hw).toEqual({ seams: 10, 'end-caps': 20, hangers: 80 })
    expect(laid.totalLinearFeet).toBe(200)
    // A first centreline and from-origin seams: full 12' pieces, the rest last.
    const own = cutList(example('linear_baffle', { firstBaffle: 3, seams: 'from origin' }), island('b', 0, 0, 240, 120))
    expect(own.skus).toEqual({ "Baffle 12'-0": 10, "Baffle 8'-0": 10 })
    expect(cutList(example('linear_baffle', { spacing: 0.5 }), island('b', 0, 0, 240, 120)).laid.blockers[0]).toMatch(/spacing: 0.5 in is less than one baffle/)
  })

  it('planks: full rows with equal ripped edges, half stagger, a clip where each row crosses a carrier', () => {
    const { laid, skus, hw } = cutList(example('plank_slat', { hangerSpacing: 48 }), island('p', 0, 0, 240, 100))
    expect(laid.blockers).toEqual([])
    // 100" at a 6-1/2" module: 14 full rows and two rows ripped to 4-1/4".
    expect(skus["Plank ripped 8'-0 × 4-1/4in"]).toBe(4)
    expect((skus["Plank 8'-0"] ?? 0) + (skus['Plank 48in'] ?? 0)).toBe(42)
    expect(skus['Plank 48in']).toBe(14)
    expect(hw['plank-clips']).toBe(16 * 6)
    expect(hw['seams']).toBe(32)
  })

  it('lay-in grid: centred borders, panels count each and never add linear feet', () => {
    const { laid, skus, hw } = cutList(example('panel_grid'), island('g', 0, 0, 220, 170))
    expect(laid.blockers).toEqual([])
    expect(skus['Panel 24 × 48in']).toBe(16)
    expect(skus['Panel cut 14 × 37in']).toBe(4)
    expect(skus["Main tee 12'-0"]).toBe(3)
    expect(skus['Cross tee 48in']).toBe(18)
    expect(skus['Cross tee cut 37in']).toBe(18)
    expect(hw['hangers']).toBe(18)
    const panels = laid.skus.filter((s) => s.family.startsWith('Panel'))
    expect(panels.every((s) => s.linearFeet === 0 && s.panel === true)).toBe(true)
    const linear = laid.skus.filter((s) => !s.family.startsWith('Panel')).reduce((t, s) => t + s.linearFeet, 0)
    expect(laid.totalLinearFeet).toBeCloseTo(linear)
    // From origin: full panels from the corner, the cut last.
    const origin = cutList(example('panel_grid', { layout: 'from origin' }), island('g', 0, 0, 220, 170))
    expect(origin.skus['Panel 24 × 48in']).toBe(27)
    expect(origin.skus['Panel cut 4 × 26in']).toBe(1)
  })

  it('writes a fraction under an inch without a leading 0', () => {
    expect(formatPieceLength(0.9375)).toBe('15/16in')
  })
})
