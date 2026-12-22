/**
 * Everything a takeoff shows is recomputed from the markups whenever anything
 * changes — right for working, useless for bidding. Change a spec and the
 * number you sent last week is simply gone, with nothing to compare against.
 *
 * These cover what gets frozen and what a re-run reports as having moved.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calculatePieces, calculateScopeQuantities, type Markup, type PieceResult, type Scope } from '@redbeam/domain'
import {
  ensureDocumentAndPage, latestFrozenCalculation, listCalculationQuantities, migrate,
  recordFrozenCalculation, SqlJsDriver, upsertScope, type QuantityResultInput,
} from '@redbeam/store'
import { calculationFor, componentsOf, deltaBetween, ENGINE_VERSION, shownQuantities } from './commit.js'

const seg = (n: number) => ({ a: { x: n, y: 0 }, b: { x: n + 10, y: 0 } })

const piece = (n: number, startCap = true) => ({
  insideSegment: seg(n),
  fullSegment: seg(n),
  family: 'full',
  stockFraction: 1,
  startCap,
})

const result = (over: Partial<PieceResult> = {}): PieceResult => ({
  productType: 'planks',
  quantities: [{ itemKey: 'primary_stock', label: 'Planks', quantity: 2, unit: 'EA' }],
  cells: [],
  runs: [{
    pageId: 'd-p0',
    region: [],
    feetPerPoint: 0.1,
    layout: {
      origin: { x: 0, y: 0 },
      segments: [],
      pieces: [piece(0), piece(20, false)],
      railSegments: [],
      railPieces: [piece(40)],
    },
  }],
  blockers: [],
  ...over,
} as unknown as PieceResult)

const scope = {
  id: 's1', label: 'C-MT-01', scopeType: 'area', color: '#000',
  specifications: { productType: 'planks', plankWidth: '6' },
} as unknown as Scope

const source = {
  documentId: 'doc-1',
  markups: [{ id: 'm1', pageId: 'd-p0', kind: 'area', rings: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] }],
  calibrations: new Map([['d-p0', 0.1]]),
}

describe('componentsOf', () => {
  it('records every piece the layout placed, not just the total', () => {
    // "299 planks" is not checkable. 299 line segments are.
    const c = componentsOf(result(), 'doc-1')
    expect(c.filter((x) => x.componentKind === 'run_piece')).toHaveLength(2)
    expect(c.filter((x) => x.componentKind === 'suspension_rail')).toHaveLength(1)
  })

  it('keeps the installed geometry and the stock it came from', () => {
    // They differ wherever a piece overhangs, which is the whole of a waste
    // conversation, so a frozen bid has to carry both.
    const first = componentsOf(result(), 'doc-1')[0]!
    expect(first.geometry).toEqual({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 } })
    expect(first.properties).toMatchObject({ stockStart: { x: 0, y: 0 }, family: 'full' })
  })

  it('records a panel product as cells instead', () => {
    const cells = [{
      pageId: 'd-p2', gridRow: 1, gridColumn: 2, clippedRegion: [], stockPath: [],
      coverageFraction: 1, stockFraction: 1, fullPath: [], clippedArea: 4,
    }]
    const c = componentsOf(result({ cells } as never), 'doc-1')
    expect(c.filter((x) => x.componentKind === 'panel_cell')).toHaveLength(1)
    expect(c.find((x) => x.componentKind === 'panel_cell')?.pageId).toBe('d-p2')
  })
})

describe('calculationFor', () => {
  const rollup: QuantityResultInput[] = [
    { itemKey: 'area_sf', label: 'Area', quantity: 200, unit: 'SF' },
  ]

  it('freezes what the panel was showing, roll-up and pieces together', () => {
    // Freezing a subset of what was on screen would be a trap: somebody
    // believes they committed the numbers they were looking at.
    const input = calculationFor(scope, result(), rollup, source)
    expect(input.quantities.map((q) => q.itemKey)).toEqual(['area_sf', 'primary_stock'])
  })

  it('stamps the engine, because two runs that disagree mean different things', () => {
    // Same engine: a bug. Different engine: a changelog entry.
    expect(calculationFor(scope, result(), rollup, source).engineVersion).toBe(ENGINE_VERSION)
  })

  it('keeps the geometry itself, not a reference to it', () => {
    // A markup that is later moved or deleted must not silently change what a
    // frozen bid was based on.
    const input = calculationFor(scope, result(), rollup, source)
    const snap = input.geometrySnapshot as { markups: Array<{ id: string, rings: unknown }> }
    expect(snap.markups[0]?.id).toBe('m1')
    expect(snap.markups[0]?.rings).toEqual([[{ x: 0, y: 0 }, { x: 1, y: 1 }]])
  })

  it('records the specification and calibration it was computed from', () => {
    const input = calculationFor(scope, result(), rollup, source)
    expect(input.specificationsSnapshot).toEqual({ productType: 'planks', plankWidth: '6' })
    expect(input.calibrationSnapshot).toEqual({ 'd-p0': 0.1 })
  })
})

describe('a hand-counted scope', () => {
  /*
   * An area scope with no product measures its area and perimeter twice: once
   * in the roll-up and once as its bill lines (0.3.177). Saving both failed
   * with "UNIQUE constraint failed: quantity_results.calculation_run_id,
   * quantity_results.item_key", so the scope's numbers were never stored.
   */
  const cal = { feetPerPoint: 0.1, pageWidth: 1000, pageHeight: 1000 }
  const page = { width: 1000, height: 1000 }
  const square = (x: number, side: number) =>
    [{ x, y: 0.1 }, { x: x + side, y: 0.1 }, { x: x + side, y: 0.1 + side }, { x, y: 0.1 + side }]
  const cases = [
    { scopeType: 'area', kind: 'area', rings: [square(0.1, 0.1234), square(0.5, 0.0777)], keys: ['area_sf', 'perimeter_lf'] },
    { scopeType: 'linear', kind: 'polyline', rings: [[{ x: 0.1, y: 0.1 }, { x: 0.6543, y: 0.1 }]], keys: ['length_lf'] },
    { scopeType: 'count', kind: 'count', rings: [[{ x: 0.1, y: 0.1 }], [{ x: 0.2, y: 0.1 }]], keys: ['count_ea'] },
  ] as const

  it.each(cases)('is stored, each number once ($scopeType)', async ({ scopeType, kind, rings, keys }) => {
    const hand: Scope = { ...scope, label: 'CL06-racetrack', scopeType, specifications: { productType: 'custom_assembly' } }
    const markups = rings.map((ring, i): Markup =>
      ({ id: `m${i}`, scopeId: hand.id, documentId: 'doc-1', pageId: 'p1', kind, rings: [[...ring]] }))
    const rollup = calculateScopeQuantities(hand, markups, cal)
    const pieces = calculatePieces(hand, markups, cal, { scopeDirection: null, pageSize: page })

    const dir = fileURLToPath(new URL('../../../packages/store/migrations/', import.meta.url))
    const db = await SqlJsDriver.open()
    await migrate(db, readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
      .map((f) => ({ version: Number.parseInt(f, 10), name: f, sql: readFileSync(dir + f, 'utf8') })))
    await ensureDocumentAndPage(db, { id: 'doc-1', relativePath: 'a.pdf', displayName: 'a' },
      { id: 'p1', documentId: 'doc-1', pageNumber: 1, ...page })
    await upsertScope(db, { ...hand, archivedAt: null })
    await recordFrozenCalculation(db, calculationFor(hand, pieces, rollup, { documentId: 'doc-1', markups, calibrations: new Map() }))

    const saved = await listCalculationQuantities(db, (await latestFrozenCalculation(db, hand.id))!.id)
    expect(saved.map((q) => q.itemKey)).toEqual(keys)
    // And what is stored matches what is shown, or it would save again forever.
    expect(deltaBetween(saved, shownQuantities(rollup, pieces.quantities))).toEqual([])
  })

  it('keeps two different pieces whose names shorten to the same key', () => {
    const part = (label: string, quantity: number) => ({ itemKey: 'pieces.a-1', label, quantity, unit: 'EA' })
    expect(shownQuantities([], [part('A-1', 3), part('A 1', 5)]).map((q) => [q.itemKey, q.quantity]))
      .toEqual([['pieces.a-1', 3], ['pieces.a-1#2', 5]])
  })
})

describe('deltaBetween', () => {
  const q = (key: string, n: number): QuantityResultInput =>
    ({ itemKey: key, label: key, quantity: n, unit: 'EA' })

  it('says nothing when nothing moved', () => {
    expect(deltaBetween([q('a', 1), q('b', 2)], [q('a', 1), q('b', 2)])).toEqual([])
  })

  it('reports only what changed', () => {
    // A list of forty identical rows hides the one that is not.
    const d = deltaBetween([q('a', 1), q('b', 2)], [q('a', 1), q('b', 5)])
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ itemKey: 'b', committed: 2, live: 5 })
  })

  it('reports an item that stopped being produced', () => {
    // Quietly dropping it from the comparison would hide exactly the kind of
    // movement worth seeing.
    const d = deltaBetween([q('joiners', 20)], [])
    expect(d[0]).toMatchObject({ itemKey: 'joiners', committed: 20, live: null })
  })

  it('reports an item that only exists now', () => {
    const d = deltaBetween([], [q('suspension_rails', 26)])
    expect(d[0]).toMatchObject({ committed: null, live: 26 })
  })
})
