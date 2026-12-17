import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calculatePieces, layoutGroupsFor, perimeterTrimLengthFeet, scopeDefaultDirectionFrom } from './takeoff.js'
import { regionArea } from './geometry.js'
import type { Calibration, Markup, Scope } from './scope.js'
import type { NormalizedDirection } from './pattern.js'

const here = dirname(fileURLToPath(import.meta.url))
const FIXTURE_DIR = join(here, '..', '..', '..', 'fixtures')

interface Fixture {
  name: string
  source: { scopeId: string }
  scope: { label: string; productType: string; specifications: Record<string, unknown> }
  calibration: Calibration & { pageWidth: number; pageHeight: number }
  markups: Array<{ id: string; kind: Markup['kind']; page?: number; rings: Markup['rings'] }>
  expected: { pieces: Record<string, number | string> }
}

const load = (name: string): Fixture =>
  JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), 'utf8')) as Fixture

/**
 * The scope default orientation, captured from the same Qt project alongside
 * the fixtures. It is not inside the fixture JSON because the dump covers the
 * scope's markups; pinning it here keeps it read from the oracle, not guessed.
 */
const DIRECTION: Record<string, NormalizedDirection> = {
  'TALJFK-C-MT-01-panels': [{ x: 0.23, y: 0.51 }, { x: 0.23, y: 0.68 }],
  'TALJFK-C-MT-02-panels': [{ x: 0.542, y: 0.61 }, { x: 0.5633, y: 0.61 }],
}

function scopeOf(f: Fixture): Scope {
  return {
    id: f.source.scopeId,
    label: f.scope.label,
    scopeType: 'area',
    color: '#000',
    specifications: { ...f.scope.specifications, productType: f.scope.productType },
  }
}

const markupsOf = (f: Fixture): Markup[] => f.markups.map((m) => ({
  id: m.id, scopeId: f.source.scopeId, documentId: 'fixture',
  pageId: `p${m.page ?? 0}`, kind: m.kind, rings: m.rings,
}))

const optsOf = (f: Fixture, name: string) => ({
  scopeDirection: DIRECTION[name]!,
  pageSize: { width: f.calibration.pageWidth, height: f.calibration.pageHeight },
})

describe('calculatePieces — end to end from raw markups', () => {
  // This is the whole pipeline: markups in, orderable pieces out, grouped and
  // laid out the way the app will do it. panels.test.ts proves the cell maths;
  // this proves the wiring around it, which is where a piece count really goes
  // wrong.
  it.each([
    ['TALJFK-C-MT-01-panels', 662],
    ['TALJFK-C-MT-02-panels', 54],
  ])('%s reproduces the Qt panel count', (name, want) => {
    const f = load(name)
    const r = calculatePieces(scopeOf(f), markupsOf(f), f.calibration, optsOf(f, name))
    expect(r.blockers).toEqual([])
    expect(r.productType).toBe('panels')
    const panels = r.quantities.find((q) => q.itemKey === 'panel_count')
    expect(panels?.quantity).toBe(want)
    expect(panels?.quantity).toBe(f.expected.pieces['panelCount'])
    expect(panels?.unit).toBe('EA')
  })

  it('splits half and full so the two sum back to the ordered count', () => {
    const f = load('TALJFK-C-MT-01-panels')
    const r = calculatePieces(scopeOf(f), markupsOf(f), f.calibration, optsOf(f, 'TALJFK-C-MT-01-panels'))
    const q = (k: string) => r.quantities.find((x) => x.itemKey === k)?.quantity ?? 0
    // 565 full + 194 halves, and two halves make one ordered panel.
    expect(q('panel_full') + q('panel_half') / 2).toBe(q('panel_count'))
  })

  it('ignores markups belonging to another scope', () => {
    const f = load('TALJFK-C-MT-02-panels')
    const mine = markupsOf(f)
    const foreign = mine.map((m) => ({ ...m, id: `${m.id}-x`, scopeId: 'someone-else' }))
    const r = calculatePieces(scopeOf(f), [...mine, ...foreign], f.calibration, optsOf(f, 'TALJFK-C-MT-02-panels'))
    expect(r.quantities.find((q) => q.itemKey === 'panel_count')?.quantity).toBe(54)
  })

  it('keeps the same markup on two sheets on separate grids', () => {
    // Normalized coordinates repeat on every sheet. Sharing a grid across
    // pages would merge two ceilings into one and move every seam.
    const f = load('TALJFK-C-MT-02-panels')
    const page39 = markupsOf(f)
    const page40 = page39.map((m) => ({ ...m, id: `${m.id}-p40`, pageId: 'p40' }))
    const r = calculatePieces(scopeOf(f), [...page39, ...page40], f.calibration, optsOf(f, 'TALJFK-C-MT-02-panels'))
    expect(r.quantities.find((q) => q.itemKey === 'panel_count')?.quantity).toBe(108)
  })
})

describe('blockers rather than zeros', () => {
  const base = (over: Record<string, unknown> = {}): Scope => ({
    id: 's', label: 'S', scopeType: 'area', color: '#000',
    specifications: { productType: 'panels', panelWidth: '2', panelWidthUnit: 'ft',
      panelLength: '4', panelLengthUnit: 'ft', ...over },
  })
  const cal: Calibration = { feetPerPoint: 0.1, pageWidth: 1000, pageHeight: 1000 }
  const page = { width: 1000, height: 1000 }
  const dir: NormalizedDirection = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }]

  /** A square of ceiling, big enough that any product lays something into it. */
  const areaMarkup = (): Markup => ({
    id: 'a1', scopeId: 's', documentId: 'd', pageId: 'p0', kind: 'area',
    rings: [[
      { x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 },
    ]],
  })

  it('names the missing measure instead of reporting zero panels', () => {
    // A 0 in a BOM reads as "nothing to order", which is a different and much
    // more expensive claim than "this scope is not configured yet".
    const r = calculatePieces(base({ panelWidth: '' }), [], cal, { scopeDirection: dir, pageSize: page })
    expect(r.quantities).toEqual([])
    expect(r.blockers).toContain('Panel W')
  })

  it('blocks on a missing direction the way the Qt build does', () => {
    const r = calculatePieces(base(), [], cal, { scopeDirection: null, pageSize: page })
    expect(r.quantities).toEqual([])
    expect(r.blockers.join(' ')).toContain('Orientation')
  })

  it('treats a custom assembly as hand-quantified, not blocked', () => {
    const r = calculatePieces(
      base({ productType: 'custom_assembly' }), [], cal,
      { scopeDirection: dir, pageSize: page },
    )
    expect(r.blockers).toEqual([])
    expect(r.quantities).toEqual([])
  })

  it('gives a hand-counted scope its count, length and area as verified lines (#281)', () => {
    const m = (id: string, kind: Markup['kind'], ring: Array<{ x: number; y: number }>, pageId = 'p1'): Markup =>
      ({ id, scopeId: 's', documentId: 'd', pageId, kind, rings: [ring] })
    const counted = { ...base({ productType: 'custom_assembly' }), scopeType: 'count' as const }
    const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 0.1 + i * 0.01, y: 0.5 }))
    const markups = [
      m('row', 'count', pts(5)),                                // an agent's row of five in one markup
      m('one', 'count', [{ x: 0.2, y: 0.2 }]),                  // one click on the canvas
      m('run', 'polyline', [{ x: 0.1, y: 0.1 }, { x: 0.6, y: 0.1 }]),   // 500 pt = 50 ft
      m('room', 'area', [{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 0.1, y: 0.1 }, { x: 0, y: 0.1 }]),   // 10 ft x 10 ft
    ]
    const r = calculatePieces(counted, markups, cal, { scopeDirection: null, pageSize: page })
    expect(r.blockers).toEqual([])
    expect(r.confidence).toBe('verified')
    expect(r.quantities.map((q) => [q.itemKey, q.quantity, q.unit])).toEqual([
      ['count_ea', 6, 'EA'], ['length_lf', 50, 'LF'], ['area_sf', 100, 'SF'], ['perimeter_lf', 40, 'LF'],
    ])
    // A run on a sheet with no scale is left out and said, not read as zero.
    const off = calculatePieces(counted, [m('a', 'count', pts(2)), m('r', 'polyline', [{ x: 0, y: 0 }, { x: 1, y: 0 }], 'p2')], cal,
      { scopeDirection: null, pageSize: page, calibrations: new Map([['p1', cal]]) })
    expect(off.quantities.map((q) => q.quantity)).toEqual([2])
    expect(off.warnings?.[0]).toContain('no scale')
  })

  /**
   * This used to assert the opposite: that baffles and planks returned a
   * blocker reading "not verified against the Qt build" and no numbers.
   *
   * That was the wrong shape of honesty. A blocker means "this cannot be
   * computed", and it can — pieces.ts has been a complete port for months. What
   * is actually true is that nobody has checked it against the oracle, which is
   * a CONFIDENCE, and bom.ts already carries confidence per line. So the counts
   * are produced and every line they produce is still marked unverified
   * downstream; see the BOM test below, which is what keeps that promise.
   */
  it('computes run counts rather than blocking on them', () => {
    for (const t of ['baffle', 'planks', 'baffle_cassette']) {
      const r = calculatePieces(
        base({ productType: t, spacing: '2', spacingUnit: 'ft', stockLength: '10',
               stockLengthUnit: 'ft', plankWidth: '1', plankWidthUnit: 'ft',
               maxConnectorSpacing: '3', maxConnectorSpacingUnit: 'ft',
               // A cassette is a module and needs its width and length (unread by the other two).
               cassetteWidth: '4', cassetteWidthUnit: 'ft', cassetteLength: '10', cassetteLengthUnit: 'ft' }),
        [areaMarkup()], cal, { scopeDirection: dir, pageSize: page },
      )
      expect(r.blockers, t).toEqual([])
      expect(r.quantities.map((q) => q.itemKey), t).toContain('primary_stock')
    }
  })

  /**
   * A scope spans sheets and sheets are not drawn at one scale.
   *
   * Before 06.11 every markup in the scope was converted with whichever page
   * happened to be open, so the same ceiling on a 1/4" details sheet and a 1/8"
   * plan came out identical. Here the second page is at half the feet-per-point
   * of the first, so its identical markup covers a quarter of the area — and
   * the panel count has to reflect that rather than doubling the first page.
   */
  it('measures each page at its own scale, not the open page’s', () => {
    const onP0 = { ...areaMarkup(), id: 'a-p0', pageId: 'p0' }
    const onP1 = { ...areaMarkup(), id: 'a-p1', pageId: 'p1' }
    const calibrations = new Map([
      ['p0', cal],
      ['p1', { ...cal, feetPerPoint: cal.feetPerPoint / 2 }],
    ])

    const same = calculatePieces(base(), [onP0, onP1], cal, {
      scopeDirection: dir, pageSize: page,
      calibrations: new Map([['p0', cal], ['p1', cal]]),
    })
    const mixed = calculatePieces(base(), [onP0, onP1], cal, {
      scopeDirection: dir, pageSize: page, calibrations,
    })

    const count = (r: ReturnType<typeof calculatePieces>) =>
      r.quantities.find((q) => q.itemKey === 'panel_count')?.quantity ?? 0

    expect(count(same)).toBeGreaterThan(0)
    // Half the scale is a quarter of the area, so the second page contributes
    // far fewer panels than the first rather than the same number again.
    expect(count(mixed)).toBeLessThan(count(same))
    expect(count(mixed)).toBeGreaterThan(count(same) / 2)
  })

  /**
   * A page with no scale has no measurement. Falling back to another page's
   * calibration would report a number that looks fine and is wrong, which is
   * the one outcome worse than reporting nothing.
   */
  it('skips a page that has no calibration rather than borrowing one', () => {
    const onP0 = { ...areaMarkup(), id: 'a-p0', pageId: 'p0' }
    const onP1 = { ...areaMarkup(), id: 'a-p1', pageId: 'p1' }
    const only0 = calculatePieces(base(), [onP0, onP1], cal, {
      scopeDirection: dir, pageSize: page, calibrations: new Map([['p0', cal]]),
    })
    const just0 = calculatePieces(base(), [onP0], cal, {
      scopeDirection: dir, pageSize: page, calibrations: new Map([['p0', cal]]),
    })
    const n = (r: ReturnType<typeof calculatePieces>) =>
      r.quantities.find((q) => q.itemKey === 'panel_count')?.quantity ?? 0
    expect(n(only0)).toBe(n(just0))
  })

  it('still blocks a run product that is missing a required measure', () => {
    const r = calculatePieces(
      base({ productType: 'baffle', spacing: '2', spacingUnit: 'ft' }),
      [areaMarkup()], cal, { scopeDirection: dir, pageSize: page },
    )
    expect(r.quantities).toEqual([])
    expect(r.blockers.length).toBeGreaterThan(0)
  })
})

describe('scopeDefaultDirectionFrom', () => {
  it('reads the nested object real projects store', () => {
    const d = scopeDefaultDirectionFrom({
      scopeDefaultDirection: { sourcePage: 39, x1: 0.23, y1: 0.51, x2: 0.23, y2: 0.68 },
    })
    expect(d).toEqual([{ x: 0.23, y: 0.51 }, { x: 0.23, y: 0.68 }])
  })

  it('returns null rather than guessing an axis', () => {
    // A substituted direction silently moves every seam.
    expect(scopeDefaultDirectionFrom({})).toBeNull()
    expect(scopeDefaultDirectionFrom({ scopeDefaultDirection: 'north' })).toBeNull()
    expect(scopeDefaultDirectionFrom({ scopeDefaultDirection: { x1: 1 } })).toBeNull()
    // zero length is no direction at all
    expect(scopeDefaultDirectionFrom({
      scopeDefaultDirection: { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 },
    })).toBeNull()
  })
})

describe('layoutGroupsFor', () => {
  const cal: Calibration = { feetPerPoint: 0.1, pageWidth: 1000, pageHeight: 1000 }
  const page = { width: 1000, height: 1000 }
  const dir: NormalizedDirection = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }]
  const rect = (x: number, y: number, w: number, h: number) =>
    [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]
  const mk = (id: string, kind: Markup['kind'], ring: Array<{ x: number; y: number }>, pageId = 'p1'): Markup =>
    ({ id, scopeId: 's', documentId: 'd', pageId, kind, rings: [ring] })

  it('gives each area its own group under a scope default', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2)), mk('b', 'area', rect(0.5, 0.5, 0.2, 0.2))],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(groups).toHaveLength(2)
  })

  it('puts a cutout in the SAME group as the area containing it', () => {
    // Keyed by its own id, an opening would get its own grid and never punch
    // a hole in anything.
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.4, 0.4)), mk('c', 'cutout', rect(0.2, 0.2, 0.1, 0.1))],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]!.region).toHaveLength(2)
  })

  it('clips a cutout across the edge of its area to a notch, and one starting outside the same', () => {
    // 2026-09-10: the part outside used to be laid out as material, and a
    // cutout whose first vertex was outside found no owner at all.
    const pageArea = 0.4 * 0.4 * page.width * page.height
    const inside = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.4, 0.4)), mk('c', 'cutout', rect(0.4, 0.2, 0.2, 0.1))],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(inside).toHaveLength(1)
    expect(inside[0]!.region).toHaveLength(1)   // a notch, not a hole
    expect(regionArea(inside[0]!.region)).toBeCloseTo(pageArea - 0.1 * 0.1 * page.width * page.height, 6)

    const ring = rect(0.4, 0.2, 0.2, 0.1)
    const fromOutside = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.4, 0.4)), mk('c', 'cutout', [ring[1]!, ring[2]!, ring[3]!, ring[0]!])],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(regionArea(fromOutside[0]!.region)).toBeCloseTo(regionArea(inside[0]!.region), 6)
  })

  it('leaves a group with no cutout exactly as drawn', () => {
    const [plain] = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.4, 0.4))], cal, { scopeDirection: dir, pageSize: page },
    )
    const [beside] = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.4, 0.4)), mk('c', 'cutout', rect(0.7, 0.7, 0.1, 0.1))],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(beside!.region).toEqual(plain!.region)
  })

  it('never shares a group across pages', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2), 'p1'),
       mk('a2', 'area', rect(0.1, 0.1, 0.2, 0.2), 'p2')],
      cal, { scopeDirection: dir, pageSize: page },
    )
    expect(groups).toHaveLength(2)
  })

  it('carries a placed pattern origin into the group, in PDF points', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))],
      cal,
      { scopeDirection: dir, pageSize: page, areaOrigins: new Map([['a', { x: 0.15, y: 0.2 }]]) },
    )
    expect(groups[0]!.origin).toEqual({ x: 150, y: 200 })
  })

  it('ignores a pattern origin that is not inside the area', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))],
      cal,
      { scopeDirection: dir, pageSize: page, areaOrigins: new Map([['a', { x: 0.9, y: 0.9 }]]) },
    )
    expect(groups[0]!.origin).toBeUndefined()
  })

  it('starts an unplaced area at the default corner when one is given', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))],
      cal,
      { scopeDirection: dir, pageSize: page, defaultPatternCorner: 'top-left' },
    )
    expect(groups[0]!.origin).toEqual({ x: 100, y: 100 })
  })

  it('lets a placed origin beat the default corner', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))],
      cal,
      {
        scopeDirection: dir, pageSize: page, defaultPatternCorner: 'bottom-right',
        areaOrigins: new Map([['a', { x: 0.15, y: 0.2 }]]),
      },
    )
    expect(groups[0]!.origin).toEqual({ x: 150, y: 200 })
  })

  it('keeps the automatic seed when no default corner is given', () => {
    const groups = layoutGroupsFor(
      [mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))], cal, { scopeDirection: dir, pageSize: page },
    )
    expect(groups[0]!.origin).toBeUndefined()
  })

  it('returns nothing without a direction, rather than an ungridded group', () => {
    expect(layoutGroupsFor([mk('a', 'area', rect(0.1, 0.1, 0.2, 0.2))], cal,
      { scopeDirection: null, pageSize: page })).toEqual([])
  })

  it('ignores kinds that are not takeoff geometry', () => {
    expect(layoutGroupsFor(
      [mk('s', 'shape', rect(0.1, 0.1, 0.2, 0.2)), mk('d', 'dimension', rect(0.3, 0.3, 0.1, 0.1))],
      cal, { scopeDirection: dir, pageSize: page },
    )).toEqual([])
  })
})

/**
 * A scope that cannot produce a layout says why.
 *
 * Reported by a user as "the numbers aren't calculating": C-MT-01, a plank
 * scope with a calibrated sheet, a scope-default direction and two drawn
 * areas, produced no quantities AND no blockers — the same empty result an
 * untouched scope gives. No number, and no reason for its absence.
 *
 * The cause was upstream (the app skipped pages whose size it had not
 * recorded, so grouping saw no usable calibration and dropped every markup),
 * but the calculation's own answer was the thing that made it undiagnosable.
 */
describe('an empty piece result', () => {
  const direction = [{ x: 0.5, y: 0.6 }, { x: 0.5, y: 0.3 }] as const
  const specs = {
    productType: 'planks',
    plankWidth: '6', plankWidthUnit: 'in',
    stockLength: '12', stockLengthUnit: 'ft',
  }
  const scope = {
    id: 's1', label: 'C-MT-01', scopeType: 'area', color: '#000', specifications: specs,
  } as unknown as Scope
  const cal = { feetPerPoint: 0.111, pageWidth: 612, pageHeight: 792 }
  const markup = {
    id: 'm1', scopeId: 's1', documentId: 'd', pageId: 'd-p0', kind: 'area',
    rings: [[{ x: 0.2, y: 0.4 }, { x: 0.7, y: 0.4 }, { x: 0.7, y: 0.6 }, { x: 0.2, y: 0.6 }]],
  } as unknown as Markup

  const opts = (pageKnown: boolean) => ({
    scopeDirection: direction as unknown as NormalizedDirection,
    pageSize: { width: 612, height: 792 },
    calibrations: new Map(pageKnown ? [['d-p0', cal]] : []),
    pageSizes: new Map(pageKnown ? [['d-p0', { width: 612, height: 792 }]] : []),
  })

  it('produces quantities when the page is known', () => {
    const r = calculatePieces(scope, [markup], cal, opts(true))
    expect(r.blockers).toEqual([])
    expect(r.quantities.length).toBeGreaterThan(0)
  })

  it('names the missing scale rather than returning silence', () => {
    const r = calculatePieces(scope, [markup], cal, opts(false))
    expect(r.quantities).toEqual([])
    expect(r.blockers).toEqual(['a scale on the sheet these markups are drawn on'])
  })

  it('stays silent when nothing has actually been drawn', () => {
    // Nothing drawn is not a problem to report; it is just nothing yet.
    const r = calculatePieces(scope, [], cal, opts(false))
    expect(r.quantities).toEqual([])
    expect(r.blockers).toEqual([])
  })
})

/**
 * A scope spans sheets, and the calculation returns every sheet's geometry —
 * that is what the totals are made of. But a preview draws ONE sheet, so each
 * piece of geometry has to say which sheet it belongs to.
 *
 * Reported as: a region traced on sheet 9 appearing as a ghost on sheet 1.
 * Right shape, wrong sheet, and nothing there to select or move, because the
 * markups themselves are correctly page-scoped and only the layout leaked.
 */
describe('layout geometry across sheets', () => {
  const direction = [{ x: 0.5, y: 0.6 }, { x: 0.5, y: 0.3 }] as unknown as NormalizedDirection
  const ring = [{ x: 0.2, y: 0.4 }, { x: 0.7, y: 0.4 }, { x: 0.7, y: 0.6 }, { x: 0.2, y: 0.6 }]
  const cal = { feetPerPoint: 0.111, pageWidth: 612, pageHeight: 792 }
  const box = { width: 612, height: 792 }
  const on = (pageId: string, id: string) => ({
    id, scopeId: 's1', documentId: 'd', pageId, kind: 'area', rings: [ring],
  }) as unknown as Markup

  const opts = {
    scopeDirection: direction,
    pageSize: box,
    calibrations: new Map([['d-p0', cal], ['d-p8', cal]]),
    pageSizes: new Map([['d-p0', box], ['d-p8', box]]),
  }

  const scopeWith = (specs: Record<string, string>) => ({
    id: 's1', label: 'S', scopeType: 'area', color: '#000', specifications: specs,
  }) as unknown as Scope

  it('tells you which sheet each RUN was laid out on', () => {
    const scope = scopeWith({
      productType: 'planks', plankWidth: '6', plankWidthUnit: 'in',
      stockLength: '12', stockLengthUnit: 'ft',
    })
    const r = calculatePieces(scope, [on('d-p0', 'a'), on('d-p8', 'b')], cal, opts)
    expect(r.runs.length).toBe(2)
    expect(new Set(r.runs.map((x) => x.pageId))).toEqual(new Set(['d-p0', 'd-p8']))
    // Which is the whole point: one sheet's worth is separable from the total.
    expect(r.runs.filter((x) => x.pageId === 'd-p0')).toHaveLength(1)
  })

  it('tells you which sheet each panel CELL was laid out on', () => {
    const scope = scopeWith({
      productType: 'panels', panelWidth: '2', panelWidthUnit: 'ft',
      panelLength: '4', panelLengthUnit: 'ft',
    })
    const r = calculatePieces(scope, [on('d-p0', 'a'), on('d-p8', 'b')], cal, opts)
    expect(r.cells.length).toBeGreaterThan(0)
    const pages = new Set(r.cells.map((c) => c.pageId))
    expect(pages).toEqual(new Set(['d-p0', 'd-p8']))
  })
})

/**
 * Perimeter trim on a scope whose areas sit on sheets drawn at different
 * scales. It was counted at the scale of the sheet that happened to be open:
 * the same room came out at twice or half its trim depending on which.
 */
describe('perimeter trim across sheets at different scales', () => {
  const direction = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] as unknown as NormalizedDirection
  // 360 x 180 points: at 1/8" (1/9 ft per point) a 40' x 20' room, at 1/4" a 20' x 10' one.
  const ring = [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.25 }, { x: 0.1, y: 0.25 }]
  const box = { width: 1200, height: 1200 }
  const eighth = { feetPerPoint: 1 / 9, pageWidth: 1200, pageHeight: 1200 }
  const quarter = { feetPerPoint: 1 / 18, pageWidth: 1200, pageHeight: 1200 }
  const on = (pageId: string, id: string) => ({
    id, scopeId: 's1', documentId: 'd', pageId, kind: 'area', rings: [ring],
  }) as unknown as Markup
  const scope = {
    id: 's1', label: 'S', scopeType: 'area', color: '#000',
    specifications: {
      productType: 'panels', panelWidth: '2', panelWidthUnit: 'ft', panelLength: '2', panelLengthUnit: 'ft',
      perimeterTrimLength: '10', perimeterTrimLengthUnit: 'ft',
    },
  } as unknown as Scope
  const trim = (markups: Markup[], open: Calibration) => calculatePieces(scope, markups, open, {
    scopeDirection: direction,
    pageSize: box,
    calibrations: new Map([['d-p0', eighth], ['d-p1', quarter]]),
    pageSizes: new Map([['d-p0', box], ['d-p1', box]]),
  }).quantities.find((q) => q.itemKey === 'perimeter_trim')?.quantity

  it('counts each sheet at its own scale, whichever sheet is open', () => {
    // 40 + 20 + 40 + 20 in 10' lengths, and 20 + 10 + 20 + 10.
    expect(trim([on('d-p0', 'a')], eighth)).toBe(12)
    expect(trim([on('d-p1', 'b')], quarter)).toBe(6)
    expect(trim([on('d-p0', 'a'), on('d-p1', 'b')], eighth)).toBe(18)
    expect(trim([on('d-p0', 'a'), on('d-p1', 'b')], quarter)).toBe(18)
  })

  it('reads the trim length the way the engine does, per product', () => {
    expect(perimeterTrimLengthFeet(scope.specifications)).toBe(10)
    expect(perimeterTrimLengthFeet({ productType: 'baffle_cassette', cassetteWidth: '24', cassetteWidthUnit: 'in' })).toBeNull()
    expect(perimeterTrimLengthFeet({ productType: 'baffle_cassette', perimeterTrimLength: '12', perimeterTrimLengthUnit: 'ft' })).toBe(12)
    expect(perimeterTrimLengthFeet({ productType: 'baffle', perimeterTrimLength: '10', perimeterTrimLengthUnit: 'ft' })).toBeNull()
    expect(perimeterTrimLengthFeet({ productType: 'panels' })).toBeNull()
  })
})

/**
 * Where a pattern direction is stated, and which one wins.
 *
 * One orientation usually governs a whole floor, and the exceptions — a
 * corridor running the other way, a feature ceiling turned 45 degrees — are
 * exceptions. So the first direction set on a sheet applies to every area of
 * that scope on it, and each one after that corrects the area it came from.
 *
 * That FIXES the precedence rather than merely suggesting it: area beats page
 * beats scope. If page beat area, the second gesture would silently do
 * nothing, which is the one outcome that would make the rule unusable.
 */
describe('pattern direction precedence', () => {
  const across = [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] as unknown as NormalizedDirection
  const down = [{ x: 0.5, y: 0.1 }, { x: 0.5, y: 0.9 }] as unknown as NormalizedDirection
  const cal = { feetPerPoint: 0.111, pageWidth: 612, pageHeight: 792 }
  const box = { width: 612, height: 792 }
  const ring = [{ x: 0.2, y: 0.4 }, { x: 0.7, y: 0.4 }, { x: 0.7, y: 0.6 }, { x: 0.2, y: 0.6 }]
  const area = (id: string, pageId: string) => ({
    id, scopeId: 's1', documentId: 'd', pageId, kind: 'area', rings: [ring],
  }) as unknown as Markup

  const scope = {
    id: 's1', label: 'S', scopeType: 'area', color: '#000',
    specifications: {
      productType: 'planks', plankWidth: '6', plankWidthUnit: 'in',
      stockLength: '12', stockLengthUnit: 'ft',
    },
  } as unknown as Scope

  const opts = (over: Record<string, unknown>) => ({
    pageSize: box,
    calibrations: new Map([['d-p0', cal], ['d-p1', cal]]),
    pageSizes: new Map([['d-p0', box], ['d-p1', box]]),
    ...over,
  }) as never

  /**
   * The angle the pieces actually run at, per area, in whole degrees.
   *
   * Measured off a piece rather than the layout origin: the origin is where
   * the grid was seeded, which says nothing about which way it runs.
   */
  const anglesOf = (markups: Markup[], over: Record<string, unknown>) =>
    calculatePieces(scope, markups, cal, opts(over)).runs.map((r) => {
      const seg = r.layout.pieces[0]?.insideSegment
      if (seg === undefined) return NaN
      const deg = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) * 180 / Math.PI
      // A run has no head or tail, so 179 and -1 are the same orientation.
      return Math.round(((deg % 180) + 180) % 180)
    })

  it('lays out from a SHEET direction when the scope has no default', () => {
    // Not blocked: a scope with a direction stated on this sheet is not
    // missing one, and saying so would be a plain falsehood about work done.
    const r = calculatePieces(scope, [area('a', 'd-p0')], cal, opts({
      scopeDirection: null,
      pageDirections: new Map([['d-p0', across]]),
    }))
    expect(r.blockers).toEqual([])
    expect(r.runs).toHaveLength(1)
  })

  it('blocks only when there is no direction anywhere', () => {
    const r = calculatePieces(scope, [area('a', 'd-p0')], cal, opts({
      scopeDirection: null, pageDirections: new Map(), areaDirections: new Map(),
    }))
    expect(r.blockers.join(' ')).toContain('Orientation')
  })

  it('lets an AREA direction beat its sheet', () => {
    const both = [area('a', 'd-p0'), area('b', 'd-p0')]
    const shared = anglesOf(both, {
      scopeDirection: null, pageDirections: new Map([['d-p0', across]]),
    })
    const corrected = anglesOf(both, {
      scopeDirection: null,
      pageDirections: new Map([['d-p0', across]]),
      areaDirections: new Map([['b', down]]),
    })
    // The corrected area moved; the other did not.
    expect(corrected[0]).toBe(shared[0])
    expect(corrected[1]).not.toBe(shared[1])
  })

  it('lets a SHEET direction beat the scope default', () => {
    const one = [area('a', 'd-p0')]
    const byScope = anglesOf(one, { scopeDirection: across })
    const byPage = anglesOf(one, {
      scopeDirection: across, pageDirections: new Map([['d-p0', down]]),
    })
    expect(byPage[0]).not.toBe(byScope[0])
  })

  it('leaves other sheets on the scope default', () => {
    // A statement about one sheet is not a statement about the set.
    const r = calculatePieces(scope, [area('a', 'd-p0'), area('b', 'd-p1')], cal, opts({
      scopeDirection: across, pageDirections: new Map([['d-p0', down]]),
    }))
    expect(r.runs).toHaveLength(2)
  })
})

describe('linear parts', () => {
  // 1 pt = 0.1 ft on a 1000 x 1000 pt page, so a normalized width of 1.0 is
  // 1000 pt is 100 ft, and 0.37 is 37 ft.
  const cal: Calibration = { feetPerPoint: 0.1, pageWidth: 1000, pageHeight: 1000 }
  const page = { width: 1000, height: 1000 }
  const scope = (over: Record<string, unknown> = {}): Scope => ({
    id: 's', label: 'Trough', scopeType: 'linear', color: '#000',
    specifications: { productType: 'linear_parts', partLength: '10', partLengthUnit: 'ft', ...over },
  })
  const run = (id: string, y: number, x0: number, x1: number, pageId = 'p0'): Markup => ({
    id, scopeId: 's', documentId: 'd', pageId, kind: 'polyline',
    rings: [[{ x: x0, y }, { x: x1, y }]],
  })
  const q = (r: ReturnType<typeof calculatePieces>, key: string) =>
    r.quantities.find((x) => x.itemKey === key)?.quantity

  it('divides each run by the part length and rounds each up on its own', () => {
    // Four runs of 100 ft at 10 ft parts: 40 parts, no offcut.
    const four = calculatePieces(scope(), [run('a', 0.1, 0, 1), run('b', 0.2, 0, 1), run('c', 0.3, 0, 1), run('d', 0.4, 0, 1)],
      cal, { scopeDirection: null, pageSize: page })
    expect(four.blockers).toEqual([])
    expect(q(four, 'linear_parts')).toBe(40)
    expect(q(four, 'linear_measured')).toBeCloseTo(400, 6)
    expect(q(four, 'linear_ordered')).toBeCloseTo(400, 6)
    expect(q(four, 'linear_offcut')).toBeUndefined()

    // Eleven runs of 37 ft: four parts each, 44, and 33 ft of offcut.
    const eleven = Array.from({ length: 11 }, (_, i) => run(`r${i}`, 0.05 * (i + 1), 0.1, 0.47))
    const r = calculatePieces(scope(), eleven, cal, { scopeDirection: null, pageSize: page })
    expect(q(r, 'linear_parts')).toBe(44)
    expect(q(r, 'linear_measured')).toBeCloseTo(407, 6)
    expect(q(r, 'linear_ordered')).toBeCloseTo(440, 6)
    expect(q(r, 'linear_offcut')).toBeCloseTo(33, 6)
  })

  it('needs no direction, and names a missing part length', () => {
    const r = calculatePieces(scope({ partLength: '' }), [run('a', 0.1, 0, 1)], cal, { scopeDirection: null, pageSize: page })
    expect(r.quantities).toEqual([])
    expect(r.blockers).toEqual(['Part Len'])
  })

  it('counts only polylines, and each sheet at its own scale', () => {
    const area: Markup = {
      id: 'x', scopeId: 's', documentId: 'd', pageId: 'p0', kind: 'area',
      rings: [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]],
    }
    const calibrations = new Map<string, Calibration>([
      ['p0', cal],
      ['p1', { feetPerPoint: 0.2, pageWidth: 1000, pageHeight: 1000 }],  // twice the scale
    ])
    const r = calculatePieces(scope(), [area, run('a', 0.1, 0, 1), run('b', 0.1, 0, 1, 'p1')], cal,
      { scopeDirection: null, pageSize: page, calibrations })
    // 100 ft on p0 and 200 ft on p1: 10 + 20 parts.
    expect(q(r, 'linear_parts')).toBe(30)
    expect(q(r, 'linear_measured')).toBeCloseTo(300, 6)
  })

  it('is blocked, not zero, when no run has a scale', () => {
    const r = calculatePieces(scope(), [run('a', 0.1, 0, 1)], cal,
      { scopeDirection: null, pageSize: page, calibrations: new Map() })
    expect(r.quantities).toEqual([])
    expect(r.blockers).toHaveLength(1)
  })
})
