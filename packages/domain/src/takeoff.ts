/**
 * Scope roll-up to ORDERABLE quantities (plan 06 integration).
 *
 * scope.ts answers "how much area" — the measurement layer, proven against the
 * Qt build. This answers "how many pieces do I buy", which is the layer the
 * bid actually needs, and it is where the product type finally matters.
 *
 * The grouping here is the load-bearing part and is easy to get subtly wrong:
 *
 *   - Groups are keyed by PAGE as well as by direction. Normalized coordinates
 *     repeat on every sheet, so two markups at the same 0..1 position on
 *     different sheets must never share a grid.
 *   - Under a scope-default direction, directionGroupKey carries the AREA id,
 *     so every area lays out on its own grid rather than one grid spanning the
 *     sheet. On the C-MT-02 fixture that distinction is the difference between
 *     54 panels and 49 — seams do not run across a gap between two ceilings.
 *   - Cutouts join their area's group as nested rings. regionArea's even/odd
 *     rule then treats them as holes, and the cell clipper sees the opening.
 */

import { resolveScaleForRings, type ScaleRegion } from './scaleRegion.js'
import { areaSquareFeet, countEach, linearFeet, perimeterFeet, ringToPoints, type Calibration, type Markup, type Scope } from './scope.js'
import { polylineLength, trimEdgeLengths, trimPiecesForEdges, type Point, type Polygon, type Region } from './geometry.js'
import { ringsOverlap, subtractRings } from './clip.js'
import { areaRegion } from './cuts.js'
import {
  areaCornerPoint, directionGroupKey, pointInOrOnRegion, resolvePatternDirection, type PageSize,
  type AreaCorner, type NormalizedDirection,
} from './pattern.js'
import { layoutPanels, scopeDefaultGridLine, type PanelCell, type PanelLayoutGroup } from './panels.js'
import {
  layoutRuns, resolveRunInputs, runQuantities, summarizeRuns,
  type RunGroup, type RunLayoutEntry,
} from './runs.js'
import type { Segment } from './pattern.js'
import {
  measureToFeet, missingRequiredMeasures, readGranularity,
  readProductType, type ProductType, type Specifications,
} from './specs.js'
import { checkPatternRecipe, readPatternRecipe, slugOf, PATTERN_RECIPE_KEY, type ResolvedRecipe } from './patternRecipe.js'
import { layoutPattern, type BuiltInGeometry, type PatternShape } from './patternEngine.js'
import { GENERATORS, layoutPrimitive, readScopePrimitive, PRIMITIVE_KEY, type PrimitiveLayout } from './primitives.js'
import { cassetteQuantities, layoutCassettes, readCassetteInputs, type CassetteLayout } from './cassettes.js'

/**
 * The length a scope's perimeter trim is cut in, feet, or null when it has
 * none: Trim Len for panels, planks and baffle cassettes (a cassette's
 * trim was cut at its width until #177). Other products order no trim.
 */
export function perimeterTrimLengthFeet(specs: Specifications): number | null {
  const product = readProductType(specs)
  const feet = product === 'panels' || product === 'planks' || product === 'baffle_cassette'
    ? measureToFeet(specs, { valueKey: 'perimeterTrimLength', unitKey: 'perimeterTrimLengthUnit', label: 'Trim Len' })
      : null
  return feet !== null && feet > 0 ? feet : null
}

/**
 * Perimeter trim for laid-out areas: every edge of every area, cutouts
 * included, rounded up to whole lengths on its own, each area measured at
 * ITS sheet's scale. A scope spans sheets drawn at different scales; counted
 * at one sheet's, the same room came out at twice or half its trim depending
 * on which sheet happened to be open.
 */
function groupTrimPieces(
  groups: readonly PanelLayoutGroup[], trimLengthFeet: number, fallbackFeetPerPoint: number,
): number {
  let pieces = 0
  for (const g of groups) {
    // The fallback is the layout's own: a group without a scale of its own is the single-sheet case.
    const feetPerPoint = g.feetPerPoint ?? fallbackFeetPerPoint
    if (!(feetPerPoint > 0)) continue
    pieces += trimPiecesForEdges(trimEdgeLengths(g.region).map((d) => d * feetPerPoint), trimLengthFeet)
  }
  return pieces
}

/** One orderable line. `unit` is EA for pieces, matching the Qt BOM. */
export interface PieceQuantity {
  itemKey: string
  label: string
  quantity: number
  unit: string
  /**
   * The layer it belongs to, on a product made of layers (custom patterns):
   * the parts list and the BOM group by it. Absent on a one-layer product.
   */
  layer?: string
  /** A breakdown of the line above it (whole / cut); folded in the sidebar, kept in the BOM. */
  detail?: boolean
  /** A finished piece (stored primitives): its length in inches, and the line's linear feet. */
  lengthInches?: number
  linearFeet?: number
}

export interface PieceResult {
  productType: ProductType
  quantities: PieceQuantity[]
  /**
   * The laid-out cells, for the preview. Empty when nothing was laid out.
   * Carried on the result rather than recomputed by the renderer: a preview
   * drawn from a second layout run could disagree with the count beside it.
   */
  cells: PanelCell[]
  /**
   * A run product's face width in feet, when its scope states one. For the
   * preview, which draws each piece as a band that wide; absent, pieces are
   * drawn as lines.
   */
  componentWidthFeet?: number
  /**
   * Why nothing could be calculated, in the estimator's words. Empty means the
   * numbers are real. Non-empty means they are ABSENT, not zero — a scope
   * missing its panel width has no panel count, and reporting 0 would read as
   * "nothing to order".
   */
  blockers: string[]
  /**
   * The laid-out runs, for products made of runs rather than panel cells.
   *
   * Planks, baffles and cassettes produce no `cells` — their geometry is a set
   * of cut pieces along a run, not a grid — so a preview built only on `cells`
   * had nothing to draw for them and silently drew nothing. The counts were
   * right and the picture was blank, which is the one combination that makes a
   * number impossible to check by eye.
   */
  runs: RunLayoutEntry[]
  /**
   * A custom pattern's geometry, every layer, for the preview (patternEngine).
   * Absent for the built-in products, whose geometry is `cells` and `runs`.
   */
  shapes?: PatternShape[]
  /** The product's own name when it is not the type's: a pattern's name. */
  productLabel?: string
  /** A stored primitive's layout: the cut list, per-area sizes and overrides, warnings. */
  primitive?: Omit<PrimitiveLayout, 'shapes'> & { id: string; version: number; name: string; status: 'draft' | 'approved' }
  /** A pattern's layers, in order, for the layer list and the preview legend. */
  layers?: Array<{ id: string; name: string; kind: string; draft: boolean }>
  /**
   * How far to trust these numbers, when the product decides it rather than
   * its type: a pattern nobody has approved is unverified, an approved one is
   * verified. Absent: the type decides (bom.ts VERIFIED_PRODUCTS).
   */
  confidence?: 'verified' | 'unverified'
  confidenceNote?: string
  /** A baffle cassette's modules, full and partial, and their baffles (cassettes.ts). */
  cassettes?: CassetteLayout
  /** Numbers that are real but worth a second look (a cassette width that holds no whole number of baffles). */
  warnings?: string[]
}

export interface PieceOptions {
  /**
   * The scope's default pattern direction, in normalized coordinates, with the
   * page it was drawn on. Without a direction there is no grid and no layout:
   * the Qt build blocks with "add an Area, Page, or Scope Default Orientation"
   * rather than guessing, and so does this.
   */
  /**
   * Lay each area out on its own grid instead of one shared across the sheet.
   *
   * Runs already do this: `selectAutomaticOrigin` starts from the region's own
   * centre and searches for the phase that covers it in the fewest pieces, so
   * a plank scope is optimised per area whatever this says. Panels are the
   * ones pinned to the sheet, because that is what the Qt build does and what
   * the golden fixtures capture.
   */
  perAreaOrigin?: boolean
  /**
   * How far off a grid line an area edge may be drawn and still count as on
   * it, in feet, for panels and cassettes (custom patterns carry their own,
   * `edgeSnap`). Absent is the Qt build's rule, which the golden fixtures
   * capture; the app passes 1".
   */
  edgeSnapFeet?: number
  /**
   * The shortest end piece a baffle or plank run may be left with, feet,
   * when the scope does not set `minPieceLength`. Absent is the Qt rule
   * (any piece over half a point); the app passes 2'.
   */
  minPieceFeet?: number
  /**
   * A direction stated for a whole sheet, by page id — the FIRST one set on
   * that sheet for this scope. Beaten by an area's own, beats the scope
   * default. See `directionFrom`.
   */
  pageDirections?: ReadonlyMap<string, NormalizedDirection>
  /**
   * Scale regions by page id (plan 14.2).
   *
   * A markup inside a region is laid out at that region's scale rather than
   * the sheet's, which is what a details page carrying four details at four
   * scales requires. Omitted means every sheet has one scale, which is the
   * ordinary case and the one the golden fixtures capture.
   */
  scaleRegions?: ReadonlyMap<string, readonly ScaleRegion[]>
  /** A direction stated for one area, by markup id. Beats everything. */
  areaDirections?: ReadonlyMap<string, NormalizedDirection>
  /**
   * A pattern origin stated for one area, by markup id, in normalized page
   * space. The layout uses it instead of the automatic grid seed. An origin
   * that does not fall inside its area is ignored.
   */
  areaOrigins?: ReadonlyMap<string, Point>
  /**
   * Where an area with no placed origin starts: one of its own corners, or
   * null/absent for the automatic seed (sheet grid for panels, the
   * fewest-pieces phase for runs).
   *
   * Absent here because the automatic seed is what the Qt build does and what
   * the golden fixtures capture. The app passes the user's setting, which is
   * top-left by default: an estimator starts a ceiling at a corner (Aaron,
   * 2026-10-16), and that is a different total, so it is stated, not implied.
   */
  defaultPatternCorner?: AreaCorner | null
  scopeDirection?: NormalizedDirection | null
  /** Page box used for any page not listed in `pageSizes`. */
  pageSize: PageSize
  /**
   * Per-page calibration and page box (plan 06.11).
   *
   * A scope spans sheets, and sheets are not drawn at one scale — a details
   * page is not at the plan's scale, and a page box can differ across a set.
   * Without these, every markup in the scope is converted with the OPEN page's
   * calibration, so a ceiling drawn at 1/4" on sheet 10 is measured at the 1/8"
   * of sheet 9 and comes out at four times its area. The numbers look
   * plausible, which is what makes it expensive.
   *
   * Absent, both fall back to the `cal` argument and `pageSize`, which is
   * correct for the single-page case and is what the fixtures exercise.
   */
  calibrations?: ReadonlyMap<string, Calibration> | undefined
  pageSizes?: ReadonlyMap<string, PageSize> | undefined
}

/**
 * Read a scope's default direction out of its specifications.
 *
 * Real projects store it as a nested object — {sourcePage, x1, y1, x2, y2} —
 * which is exactly why Specifications is Record<string, unknown> rather than
 * a string map. Returns null when it is absent or malformed rather than
 * substituting an axis, because a guessed direction silently moves every seam.
 */
/**
 * Three places a pattern direction can be stated, and why there are three.
 *
 * On a real ceiling plan one orientation usually governs a whole floor: you
 * say it once and everything follows. The exceptions are exceptions — a
 * corridor running the other way, a feature ceiling turned 45 degrees. So the
 * first direction set on a sheet is taken to be the general statement and
 * applies to every area of that scope on it, and each one after that is read
 * as a correction to the specific area it was set from. The common case costs
 * one gesture and the exception costs one more, with no mode to remember.
 *
 * That fixes the precedence, it does not merely suggest it: AREA beats PAGE
 * beats SCOPE. If page beat area, the second gesture would silently do
 * nothing, which is the one outcome that would make the rule unusable.
 *
 * SCOPE is still the cross-sheet fallback — an orientation carried to sheets
 * nobody has stated one on — so a page with no page direction yet takes the
 * general gesture even when the scope already has a default.
 */
export function directionFrom(raw: unknown): NormalizedDirection | null {
  if (raw === null || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  const n = (k: string): number | null => (typeof d[k] === 'number' && Number.isFinite(d[k]) ? d[k] : null)
  const x1 = n('x1'), y1 = n('y1'), x2 = n('x2'), y2 = n('y2')
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null
  if (x1 === x2 && y1 === y2) return null   // a zero-length vector is no direction
  return [{ x: x1, y: y1 }, { x: x2, y: y2 }]
}

export function scopeDefaultDirectionFrom(specs: Specifications): NormalizedDirection | null {
  return directionFrom(specs['scopeDefaultDirection'])
}

/** Where the per-sheet and per-area directions live in a scope's specs. */
export const PAGE_DIRECTIONS_KEY = 'pageDirections'
export const AREA_DIRECTIONS_KEY = 'areaDirections'
/** A placed pattern origin per area, `{ x, y }` in normalized page space. */
export const AREA_ORIGINS_KEY = 'areaOrigins'

function directionMap(specs: Specifications, key: string): Map<string, NormalizedDirection> {
  const out = new Map<string, NormalizedDirection>()
  const raw = specs[key]
  if (raw === null || typeof raw !== 'object') return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const dir = directionFrom(value)
    if (dir !== null) out.set(id, dir)
  }
  return out
}

/** Directions stated for a whole sheet, by page id. */
export function pageDirectionsFrom(specs: Specifications): Map<string, NormalizedDirection> {
  return directionMap(specs, PAGE_DIRECTIONS_KEY)
}

/** Directions stated for one area, by markup id. */
export function areaDirectionsFrom(specs: Specifications): Map<string, NormalizedDirection> {
  return directionMap(specs, AREA_DIRECTIONS_KEY)
}

/** A normalized point stored the way an area origin is. Null when it is not one. */
export function areaOriginPoint(raw: unknown): Point | null {
  if (raw === null || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  if (typeof d.x !== 'number' || typeof d.y !== 'number') return null
  if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) return null
  return { x: d.x, y: d.y }
}

/** Pattern origins stated for one area, by markup id. */
export function areaOriginsFrom(specs: Specifications): Map<string, Point> {
  const out = new Map<string, Point>()
  const raw = specs[AREA_ORIGINS_KEY]
  if (raw === null || typeof raw !== 'object') return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const point = areaOriginPoint(value)
    if (point !== null) out.set(id, point)
  }
  return out
}

/**
 * Build the layout groups for a scope's markups on one calibration.
 *
 * Exported because the grouping, not the cell maths, is where a piece count
 * goes wrong, and it deserves to be testable on its own.
 */
export function layoutGroupsFor(
  markups: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
): PanelLayoutGroup[] {
  return groupRegions(markups, cal, opts).map((g) => ({
    // Carried so a preview can tell which cells belong to the sheet it draws.
    pageId: g.pageId,
    region: g.region,
    directionLine: g.directionLine,
    feetPerPoint: g.calibration.feetPerPoint,
    ...(g.origin !== undefined ? { origin: g.origin } : {}),
  }))
}

/**
 * The same grouping, for run products.
 *
 * Runs need the PAGE that panels can ignore: connectors shared between two runs
 * are one bracket to buy, and the identity of a shared location is its position
 * on a specific sheet. PDF points repeat on every page, so a page-blind key
 * would silently merge two brackets on two floors into one.
 */
export function runGroupsFor(
  markups: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
): RunGroup[] {
  return groupRegions(markups, cal, opts).map((g) => ({
    pageId: g.pageId,
    region: g.region,
    direction: { x: g.directionLine.b.x - g.directionLine.a.x, y: g.directionLine.b.y - g.directionLine.a.y },
    feetPerPoint: g.calibration.feetPerPoint,
    ...(g.origin !== undefined ? { origin: g.origin } : {}),
  }))
}

interface GroupedRegion {
  pageId: string
  region: Region
  /** The calibration this group's rings were converted with. */
  calibration: Calibration
  /** The grid seed, in this page's own PDF points. */
  directionLine: Segment
  /** A placed pattern origin in PDF points. Absent means the automatic seed. */
  origin?: Point
  /** The area this group was made from (every area is its own group). */
  markupId: string
}

/**
 * Group a scope's areas and cutouts into independent install regions.
 *
 * Shared by both product families so the grouping — which is where a piece
 * count actually goes wrong — cannot drift between them.
 *
 * EVERY page is resolved on its own terms: its own calibration, its own page
 * box, and therefore its own direction line in its own points. A markup on a
 * page with no calibration is skipped rather than measured at another page's
 * scale — a missing scale is reported by the caller as a blocker, and a wrong
 * one is not reported at all.
 */
function groupRegions(
  markups: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
): GroupedRegion[] {
  const scopeDirection = opts.scopeDirection ?? null
  const pageDirections = opts.pageDirections
  const areaDirections = opts.areaDirections
  const areaOrigins = opts.areaOrigins
  const defaultCorner = opts.defaultPatternCorner ?? null
  // Any of the three is enough to lay something out. A scope with no default
  // but a direction stated on this sheet is not blocked.
  if (!scopeDirection && (pageDirections?.size ?? 0) === 0 && (areaDirections?.size ?? 0) === 0) {
    return []
  }

  /**
   * AREA beats PAGE beats SCOPE — see `directionFrom`.
   *
   * Forced, not chosen: the first direction on a sheet is the general
   * statement and each one after it corrects a specific area, so if page beat
   * area the second gesture would silently do nothing.
   */
  const directionFor = (m: Markup): NormalizedDirection | null =>
    areaDirections?.get(m.id) ?? pageDirections?.get(m.pageId) ?? scopeDirection

  const calFor = (pageId: string): Calibration | null =>
    opts.calibrations?.get(pageId) ?? (opts.calibrations === undefined ? cal : null)
  const sizeFor = (pageId: string): PageSize =>
    opts.pageSizes?.get(pageId) ?? opts.pageSize

  /**
   * The scale a markup is laid out at: its REGION's, else its page's.
   *
   * Areas became region-aware before layout did, which left the two disagreeing
   * on a sheet carrying more than one scale — the quantity said one thing and
   * the piece count another, both confidently.
   *
   * A page with no regions returns the page calibration OBJECT unchanged
   * rather than a rebuilt one, so nothing moves where nothing has been drawn.
   * The golden fixtures go through this path.
   */
  const scaleFor = (m: Markup): { cal: Calibration | null, regionId: string | null } => {
    const pageCal = calFor(m.pageId)
    const regions = opts.scaleRegions?.get(m.pageId) ?? []
    if (regions.length === 0) return { cal: pageCal, regionId: null }
    const resolved = resolveScaleForRings(m.rings, regions, pageCal?.feetPerPoint ?? null)
    if (resolved.feetPerPoint === null) return { cal: null, regionId: null }
    if (resolved.regionId === null) return { cal: pageCal, regionId: null }
    const size = sizeFor(m.pageId)
    return {
      cal: {
        feetPerPoint: resolved.feetPerPoint,
        pageWidth: size.width,
        pageHeight: size.height,
      },
      regionId: resolved.regionId,
    }
  }

  /*
   * Keyed by page AND direction: with per-area directions two markups on one
   * sheet no longer necessarily share a grid line, so a cache on the page
   * alone would hand the second one the first one's direction.
   */
  const lineCache = new Map<string, Segment | null>()
  const lineFor = (pageId: string, dir: NormalizedDirection): Segment | null => {
    const key = `${pageId}|${dir[0].x},${dir[0].y},${dir[1].x},${dir[1].y}`
    const hit = lineCache.get(key)
    if (hit !== undefined) return hit
    const line = scopeDefaultGridLine(dir, sizeFor(pageId))
    lineCache.set(key, line)
    return line
  }

  const byKey = new Map<string, GroupedRegion>()
  /*
   * Cutouts wait until every area has its group, then each is taken out of
   * every group it overlaps on its sheet, measured in THAT group's space,
   * because a hole is in a particular ceiling and has to be at its scale.
   *
   * This used to key a cutout by the area containing its FIRST vertex and
   * push its ring in beside the area's, for the nesting rule to read as a
   * hole. A cutout across the area's edge then left its outside part
   * counted as material, and one starting outside found no owner and did
   * nothing. Clipping (clip.ts) is what a QPainterPath subtraction did.
   */
  const cutouts: Markup[] = []
  const openings = new Map<string, Polygon[]>()
  for (const m of markups) {
    if (m.kind === 'cutout') { cutouts.push(m); continue }
    if (m.kind !== 'area') continue
    const probe: Point | undefined = m.rings[0]?.[0]
    if (!probe) continue

    const { cal: pageCal, regionId } = scaleFor(m)
    const dir = directionFor(m)
    if (dir === null) continue
    const directionLine = lineFor(m.pageId, dir)
    if (pageCal === null || directionLine === null) continue

    const pageSize = sizeFor(m.pageId)
    const resolution = resolvePatternDirection(probe, {
      page: pageSize,
      scopeDirection: dir,
      // The default direction was drawn on ONE page; its own box is what its
      // normalized coordinates mean. That is the fallback page size, not this
      // markup's page.
      scopeDirectionPage: opts.pageSize,
    })
    if (!resolution) continue

    /*
     * The region is NOT part of the key, and does not need to be:
     * `directionGroupKey` already ends in the area id, so every area is its
     * own group and two details can never share one. Adding the region here
     * looked prudent and was dead: a perturbation test proved it changed
     * nothing, which is the only reason this comment is not a claim that it
     * matters.
     */
    const key = `${m.pageId}|${directionGroupKey(resolution, m.id)}`

    // The outline less its own cuts (cuts.ts), as nested rings.
    const own = areaRegion(m.rings)
    const rings = own.map((ring) => ringToPoints(ring, pageCal))
    const placed = areaOrigins?.get(m.id)
    const start = placed !== undefined && pointInOrOnRegion(placed, own)
      ? placed
      : defaultCorner !== null
        ? areaCornerPoint(own, defaultCorner, { width: pageCal.pageWidth, height: pageCal.pageHeight })
        : null
    const origin = start !== null
      ? { x: start.x * pageCal.pageWidth, y: start.y * pageCal.pageHeight }
      : undefined
    const existing = byKey.get(key)
    if (existing) existing.region.push(...rings)
    else byKey.set(key, {
      pageId: m.pageId, region: rings, calibration: pageCal, directionLine, markupId: m.id,
      ...(origin !== undefined ? { origin } : {}),
    })
  }

  for (const c of cutouts) {
    for (const [key, group] of byKey) {
      if (group.pageId !== c.pageId) continue
      const rings = c.rings.map((ring) => ringToPoints(ring, group.calibration))
      const overlapping = rings.filter((r) => group.region.some((a) => ringsOverlap(r, a)))
      if (overlapping.length === 0) continue
      const list = openings.get(key)
      if (list) list.push(...overlapping)
      else openings.set(key, overlapping)
    }
  }
  // One subtraction per group, so a second cutout cannot union the first
  // one's hole shut (see subtractRings). Groups with no cutout keep their
  // rings exactly as drawn.
  for (const [key, list] of openings) {
    const group = byKey.get(key)!
    group.region = subtractRings(group.region, list)
  }

  return [...byKey.values()]
}

/**
 * Roll a scope up to orderable pieces.
 *
 * Returns blockers rather than zeros when the scope is not ready. A missing
 * panel width means there is no panel count, and a 0 in a BOM reads as
 * "nothing to order" — which is a different and much more expensive claim.
 */
/**
 * Why a scope with everything set produced no layout groups.
 *
 * Returning no quantities AND no blockers says "there is nothing to compute",
 * which is true when nothing has been drawn and a lie when something has.
 * A scope with a calibrated sheet, a direction and two drawn areas reported
 * exactly the same empty result as an untouched one — no number and no reason
 * for its absence, which is the worst answer of the three.
 *
 * Grouping drops a markup only when its page has no calibration this
 * calculation can see, so that is what it says.
 */
function noGroups(mine: readonly Markup[]): string[] {
  if (mine.length === 0) return []
  return ['a scale on the sheet these markups are drawn on']
}

/**
 * A LINEAR PARTS product: the scope's polylines, each divided by the part
 * length and rounded up ON ITS OWN, because a part does not span two runs.
 *
 * Every run is measured at its own sheet's scale, or its scale region's, the
 * way the area products are. No direction is needed: there is no grid.
 * "Ordered" is parts times part length, and "Offcut" is what that leaves
 * over the measured length: the waste conversation, in feet.
 */
function linearParts(
  specs: Specifications,
  mine: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
): PieceResult {
  const empty = (blockers: string[]): PieceResult =>
    ({ productType: 'linear_parts', quantities: [], cells: [], runs: [], blockers })
  const partLength = measureToFeet(specs, { valueKey: 'partLength', unitKey: 'partLengthUnit', label: 'Part Len' })
  if (partLength === null || !(partLength > 0)) return empty(['Part Len'])

  const calFor = (pageId: string): Calibration | null =>
    opts.calibrations?.get(pageId) ?? (opts.calibrations === undefined ? cal : null)
  const sizeFor = (pageId: string): PageSize => opts.pageSizes?.get(pageId) ?? opts.pageSize

  let parts = 0, measured = 0, runs = 0, unscaled = 0
  for (const m of mine) {
    if (m.kind !== 'polyline') continue
    const ring = m.rings[0]
    if (!ring || ring.length < 2) continue
    runs++
    const pageCal = calFor(m.pageId)
    const regions = opts.scaleRegions?.get(m.pageId) ?? []
    const feetPerPoint = regions.length > 0
      ? resolveScaleForRings(m.rings, regions, pageCal?.feetPerPoint ?? null).feetPerPoint
      : (pageCal?.feetPerPoint ?? null)
    if (feetPerPoint === null) { unscaled++; continue }
    const size = sizeFor(m.pageId)
    const feet = polylineLength(ring, size.width, size.height) * feetPerPoint
    measured += feet
    parts += Math.ceil(feet / partLength - 1e-9)
  }
  if (runs > 0 && runs === unscaled) return empty(noGroups(mine))

  const ordered = parts * partLength
  const r1 = (x: number): number => Math.round(x * 10) / 10
  return {
    productType: 'linear_parts',
    blockers: [],
    cells: [],
    runs: [],
    quantities: [
      { itemKey: 'linear_parts', label: 'Parts', quantity: parts, unit: 'EA' },
      { itemKey: 'linear_measured', label: 'Measured length', quantity: r1(measured), unit: 'LF' },
      { itemKey: 'linear_ordered', label: 'Ordered length', quantity: r1(ordered), unit: 'LF' },
      { itemKey: 'linear_offcut', label: 'Offcut', quantity: r1(ordered - measured), unit: 'LF' },
    ].filter((q) => q.quantity > 0),
  }
}

/**
 * A "Counted by hand" scope: no layout to make, but what was taken off is
 * still the order. Its count markers (every point), its runs and its areas
 * become lines, each measured at its own sheet's scale.
 *
 * Until 0.3.177 this answered no lines at all, so 361 fins an agent counted
 * never reached the bill (#281, #158; Aaron, 2026-12-17: yes, add them).
 * The numbers are measurements, not a layout, so they are verified.
 */
function handCounted(mine: readonly Markup[], cal: Calibration, opts: PieceOptions): PieceResult {
  const calFor = (pageId: string): Calibration | null => {
    const c = opts.calibrations?.get(pageId) ?? (opts.calibrations === undefined ? cal : null)
    if (c === null) return null
    const size = opts.pageSizes?.get(pageId) ?? opts.pageSize
    const regions = opts.scaleRegions?.get(pageId) ?? []
    const measured = mine.filter((m) => m.pageId === pageId && m.kind !== 'count').map((m) => m.rings[0] ?? [])
    const fpp = regions.length > 0 ? resolveScaleForRings(measured, regions, c.feetPerPoint).feetPerPoint : c.feetPerPoint
    return fpp === null || !(fpp > 0) ? null : { feetPerPoint: fpp, pageWidth: size.width, pageHeight: size.height }
  }
  const count = countEach([...mine])
  let sf = 0, perimeter = 0, lf = 0, unscaled = 0
  for (const pageId of new Set(mine.filter((m) => m.kind !== 'count').map((m) => m.pageId))) {
    const here = mine.filter((m) => m.pageId === pageId)
    const c = calFor(pageId)
    if (c === null) { unscaled++; continue }
    sf += areaSquareFeet([...here], c)
    perimeter += perimeterFeet([...here], c)
    lf += linearFeet([...here], c)
  }
  const r1 = (x: number): number => Math.round(x * 10) / 10
  const quantities: PieceQuantity[] = [
    { itemKey: 'count_ea', label: 'Count', quantity: count, unit: 'EA' },
    { itemKey: 'length_lf', label: 'Length', quantity: r1(lf), unit: 'LF' },
    { itemKey: 'area_sf', label: 'Area', quantity: r1(sf), unit: 'SF' },
    { itemKey: 'perimeter_lf', label: 'Perimeter', quantity: r1(perimeter), unit: 'LF' },
  ]
  const shown = quantities.filter((q) => q.quantity > 0)
  // A scope that holds nothing yet, or only markups on unscaled sheets, says so rather than reading as zero.
  if (shown.length === 0 && unscaled > 0) return { productType: 'custom_assembly', quantities: [], cells: [], runs: [], blockers: noGroups(mine) }
  return {
    productType: 'custom_assembly', cells: [], runs: [], blockers: [],
    quantities: shown,
    confidence: 'verified',
    ...(unscaled > 0 ? { warnings: [`${unscaled} sheet${unscaled === 1 ? '' : 's'} with runs or areas but no scale: those are left out of Length and Area`] } : {}),
  }
}

export function calculatePieces(
  scope: Scope,
  markups: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
): PieceResult {
  const specs = scope.specifications as Specifications
  const product = readProductType(specs)
  const mine = markups.filter((m) => m.scopeId === scope.id)

  if (product === 'custom_pattern') return calculatePattern(scope, markups, cal, opts)

  const blockers = missingRequiredMeasures(product, specs)
  if (product === 'custom_assembly') return handCounted(mine, cal, opts)
  if (blockers.length > 0) return { productType: product, quantities: [], cells: [], runs: [], blockers }

  // No grid and no direction: a length, divided by a part.
  if (product === 'linear_parts') return linearParts(specs, mine, cal, opts)

  /*
   * Blocked only when there is NO direction anywhere.
   *
   * A scope with no cross-sheet default but a direction stated on this sheet
   * is not missing anything, and reporting it as blocked would be a plain
   * falsehood about work already done.
   */
  const pageDirections = opts.pageDirections ?? pageDirectionsFrom(specs)
  const areaDirections = opts.areaDirections ?? areaDirectionsFrom(specs)
  const areaOrigins = opts.areaOrigins ?? areaOriginsFrom(specs)
  if (opts.scopeDirection == null && pageDirections.size === 0 && areaDirections.size === 0) {
    return {
      productType: product,
      quantities: [],
      cells: [],
      runs: [],
      blockers: ['a pattern direction — add a Scope Default Orientation, or run the pattern along a markup edge'],
    }
  }
  // Read from the scope when the caller did not pass them: they are stored on
  // the scope, so a caller should not have to take them apart to be correct.
  const withDirections: PieceOptions = { ...opts, pageDirections, areaDirections, areaOrigins }

  if (product === 'panels') {
    const width = measureToFeet(specs, { valueKey: 'panelWidth', unitKey: 'panelWidthUnit', label: 'Panel W' })
    const length = measureToFeet(specs, { valueKey: 'panelLength', unitKey: 'panelLengthUnit', label: 'Panel L' })
    const trimLength = measureToFeet(specs, { valueKey: 'perimeterTrimLength', unitKey: 'perimeterTrimLengthUnit', label: 'Trim Len' })
    if (width === null || length === null) {
      return { productType: product, quantities: [], cells: [], runs: [], blockers: ['Panel W', 'Panel L'] }
    }
    const groups = layoutGroupsFor(mine, cal, withDirections)
    if (groups.length === 0) return { productType: product, quantities: [], cells: [], runs: [], blockers: noGroups(mine) }

    const result = layoutPanels(groups, {
      panelWidthFeet: width,
      panelLengthFeet: length,
      feetPerPoint: cal.feetPerPoint,
      panelGranularity: readGranularity(specs, 'panelGranularity'),
      ...(opts.perAreaOrigin === true ? { perAreaOrigin: true } : {}),
      ...(opts.edgeSnapFeet !== undefined ? { edgeSnapFeet: opts.edgeSnapFeet } : {}),
    })
    return {
      productType: product,
      blockers: [],
      cells: result.cells,
      // A panel product's geometry is its cells; it has no runs.
      runs: [],
      quantities: [
        { itemKey: 'panel_count', label: 'Panels', quantity: result.panelCount, unit: 'EA' },
        { itemKey: 'panel_full', label: 'Full panels', quantity: result.fullPieceCount, unit: 'EA' },
        { itemKey: 'panel_half', label: 'Half panels', quantity: result.halfPieceCount, unit: 'EA' },
        { itemKey: 'panel_quarter', label: 'Quarter panels', quantity: result.quarterPieceCount ?? 0, unit: 'EA' },
        /*
         * A panel order is panels AND trim (Aaron, 2026-09-18). Trim is cut
         * per edge of each area — every edge divided by the scope's Trim Len
         * and rounded up on its own — as the run products cut theirs. With
         * no Trim Len there is no line, not a zero.
         */
        ...(trimLength === null
          ? []
          : [{ itemKey: 'perimeter_trim', label: 'Perimeter trim', quantity: groupTrimPieces(groups, trimLength, cal.feetPerPoint), unit: 'EA' }]),
      ].filter((q) => q.quantity > 0),
    }
  }

  /*
   * Baffle cassettes.
   *
   * Aaron, 2026-09-18: "A cassette is a predefined, pre-assembled module of
   * multiple baffles onto a discrete set of backer rails that then connect
   * using torsion springs to the ceiling grid ... I provide entire modules,
   * which may cause worse yield and more offcuts than a freeform baffle
   * ceiling. For example, 2-inch-wide baffles spaced 6 inches center,
   * assembled into 24-inch-wide cassettes by 8-foot baffle length — a
   * 16-square-foot module."
   *
   * So a cassette is a PANEL — Cassette W across the baffles by the baffle
   * length along them — laid whole, never cut: the panel engine, at full
   * granularity, on the same directions the runs would follow. Baffles are
   * the modules times the baffles each holds (Cassette W over the spacing,
   * rounded down); end caps are two per baffle. Backer rails and their
   * connections are inside the module, so no rails, connectors or joiners
   * are ordered separately. Trim keeps its convention: the cassette width is
   * its trim length.
   */
  if (product === 'baffle_cassette') {
    const inputs = readCassetteInputs(specs)
    if ('missing' in inputs) return { productType: product, quantities: [], cells: [], runs: [], blockers: inputs.missing }
    const groups = layoutGroupsFor(mine, cal, withDirections)
    if (groups.length === 0) return { productType: product, quantities: [], cells: [], runs: [], blockers: noGroups(mine) }
    const layout = layoutCassettes(groups, inputs, {
      feetPerPoint: cal.feetPerPoint,
      ...(opts.perAreaOrigin === true ? { perAreaOrigin: true } : {}),
      ...(opts.edgeSnapFeet !== undefined ? { edgeSnapFeet: opts.edgeSnapFeet } : {}),
    })
    return {
      productType: product,
      blockers: [],
      // The modules themselves, for the preview: a cassette ceiling is drawn
      // as its cassettes, not as free baffle runs.
      cells: layout.cells,
      runs: [],
      cassettes: layout,
      ...(layout.warnings.length > 0 ? { warnings: layout.warnings } : {}),
      quantities: cassetteQuantities(layout),
    }
  }

  /*
   * Planks and baffles.
   *
   * These used to return a blocker reading "not verified against the Qt build
   * yet" and no numbers at all, even though pieces.ts had been a complete port
   * for months. That was the wrong shape of honesty: a blocker says "this
   * cannot be computed", and it can — what is true is that nobody has checked
   * it against the oracle, which is a CONFIDENCE, and bom.ts already carries
   * confidence per line. So the numbers are produced, and every line they
   * produce is still marked unverified downstream.
   */
  const inputs = resolveRunInputs(product, specs)
  if (inputs === null) {
    // resolveRunInputs only returns null when a required measure is missing or
    // unusable, and missingRequiredMeasures above already reported those — so
    // reaching here means a measure parsed as a number but not as a length.
    return {
      productType: product,
      quantities: [],
      cells: [],
      runs: [],
      blockers: ['a usable spacing and stock length'],
    }
  }

  const groups = runGroupsFor(mine, cal, withDirections)
  if (groups.length === 0) return { productType: product, quantities: [], cells: [], runs: [], blockers: noGroups(mine) }

  let entries
  try {
    entries = layoutRuns(groups, inputs.minPieceFeet === undefined && opts.minPieceFeet !== undefined ? { ...inputs, minPieceFeet: opts.minPieceFeet } : inputs)
  } catch (err) {
    // pieces.ts raises rather than grinding when a spacing is so small relative
    // to the region that the layout would be unbounded — a units mistake, most
    // often feet typed into an inches field. Report it as a blocker in the
    // estimator's terms rather than letting it reach a boundary as a crash.
    return {
      productType: product,
      quantities: [],
      cells: [],
      runs: [],
      blockers: [err instanceof RangeError ? err.message : 'a layout this scope can produce'],
    }
  }

  const summary = summarizeRuns(entries, inputs)
  return {
    productType: product,
    blockers: [],
    ...(inputs.componentWidthFeet > 0 ? { componentWidthFeet: inputs.componentWidthFeet } : {}),
    // A run product has no panel cells: its geometry is the cut pieces along
    // each run, which is what `runs` carries to the preview.
    cells: [],
    runs: entries,
    quantities: runQuantities(product, summary),
  }
}

/**
 * A custom pattern: every layer on the same areas, counted on its own.
 *
 * Built-in layers go through calculatePieces exactly as a scope of that
 * product would — same keys, same directions, same origins — so "Panels" in a
 * pattern is the verified panel count, not a re-derivation of it. Their
 * geometry is then handed to the pattern engine so hardware can be counted
 * against it (a clip where a rail crosses a panel joint).
 */
export function calculatePattern(
  scope: Scope,
  markups: readonly Markup[],
  cal: Calibration,
  opts: PieceOptions,
  recipeOverride?: unknown,
): PieceResult {
  const specs = scope.specifications as Specifications
  const empty = { productType: 'custom_pattern' as const, quantities: [], cells: [], runs: [] }
  if (recipeOverride === undefined && specs[PRIMITIVE_KEY] !== undefined && specs[PRIMITIVE_KEY] !== null) {
    return calculatePrimitive(scope, markups, cal, opts)
  }
  const raw = recipeOverride ?? readPatternRecipe(specs)
  if (raw === null) {
    return { ...empty, blockers: ['a pattern: pick one from the library, or have an agent design one (redbeam_save_pattern)'] }
  }
  const check = checkPatternRecipe(raw)
  if (!check.ok) return { ...empty, blockers: check.errors.map((e) => `the pattern: ${e}`) }
  const resolved: ResolvedRecipe = check.resolved
  const recipe = check.recipe
  const layers = resolved.layers.map((l) => ({ id: l.id, name: l.name, kind: l.kind, draft: l.draft }))
  const labelled = { ...empty, productLabel: recipe.name, layers }

  const mine = markups.filter((m) => m.scopeId === scope.id)
  const pageDirections = opts.pageDirections ?? pageDirectionsFrom(specs)
  const areaDirections = opts.areaDirections ?? areaDirectionsFrom(specs)
  const areaOrigins = opts.areaOrigins ?? areaOriginsFrom(specs)
  if (opts.scopeDirection == null && pageDirections.size === 0 && areaDirections.size === 0) {
    return { ...labelled, blockers: ['a pattern direction — add a Scope Default Orientation, or run the pattern along a markup edge'] }
  }
  const withDirections: PieceOptions = { ...opts, pageDirections, areaDirections, areaOrigins }
  const groups = runGroupsFor(mine, cal, withDirections)
  if (groups.length === 0) return { ...labelled, blockers: noGroups(mine) }

  const blockers: string[] = []
  const cells: PanelCell[] = []
  const runs: RunLayoutEntry[] = []
  const builtInQuantities = new Map<string, PieceQuantity[]>()
  const geometry: BuiltInGeometry[] = []
  const { [PATTERN_RECIPE_KEY]: _recipe, ...baseSpecs } = specs
  void _recipe
  for (const layer of resolved.layers) {
    if (layer.kind === 'tiles' || layer.kind === 'members' || layer.kind === 'lines' || layer.kind === 'hardware') continue
    const sub = calculatePieces(
      { ...scope, specifications: { ...baseSpecs, ...layer.specifications, productType: layer.kind } },
      markups, cal, opts,
    )
    if (sub.blockers.length > 0) {
      blockers.push(...sub.blockers.map((b) => `${layer.name}: ${b}`))
      continue
    }
    cells.push(...sub.cells)
    runs.push(...sub.runs)
    builtInQuantities.set(layer.id, sub.quantities.map((q) => ({ ...q, itemKey: `${layer.id}.${q.itemKey}`, layer: layer.name })))
    geometry.push({
      layerId: layer.id,
      polygons: sub.cells.filter((c) => c.clippedArea > 0).map((c) => ({ pageId: c.pageId ?? '', points: c.fullPath })),
      segments: sub.runs.flatMap((e) => e.layout.pieces.map((p) => ({ pageId: e.pageId, a: p.insideSegment.a, b: p.insideSegment.b }))),
    })
  }
  if (blockers.length > 0) return { ...labelled, blockers }

  const laid = layoutPattern(resolved, groups, geometry)
  if (laid.blockers.length > 0) return { ...labelled, blockers: laid.blockers }

  const listed: PieceQuantity[] = []
  for (const layer of resolved.layers) {
    const fromBuiltIn = builtInQuantities.get(layer.id)
    if (fromBuiltIn !== undefined) { listed.push(...fromBuiltIn); continue }
    listed.push(...laid.quantities.filter((q) => q.itemKey.startsWith(`${layer.id}.`)))
  }
  /*
   * Layers with the same name are one product to the estimator (700 Bay,
   * 2026-11-27: eight "Mains E-W" layers listed eight blocks). Their lines
   * with the same label and unit are summed into the first one's line;
   * percentages are not summed. Hardware items stay apart: hardwareKeys.
   */
  const quantities: PieceQuantity[] = []
  const hardwareNames = new Set(resolved.layers.filter((l) => l.kind === 'hardware').map((l) => l.name))
  const merged = new Map<string, PieceQuantity>()
  for (const q of listed) {
    const k = `${q.layer ?? ''}\u0000${q.label}\u0000${q.unit}\u0000${q.detail === true ? 1 : 0}`
    const prior = merged.get(k)
    if (prior !== undefined && q.unit !== '%' && !hardwareNames.has(q.layer ?? '')) { prior.quantity = Math.round((prior.quantity + q.quantity) * 1000) / 1000; continue }
    const copy = { ...q }
    if (prior === undefined) merged.set(k, copy)
    quantities.push(copy)
  }
  const draft = resolved.draft
  return {
    ...labelled,
    blockers: [],
    cells,
    runs,
    shapes: laid.shapes,
    quantities,
    confidence: draft ? 'unverified' : 'verified',
    ...(draft ? { confidenceNote: `${recipe.name} is a draft pattern: the counts follow its recipe, but nobody has approved it yet` } : {}),
  }
}

/**
 * A stored primitive (primitives.ts): its generator lays every area out on
 * its own, with that area's parameter overrides, and the summary is the cut
 * list. A primitive needs no pattern direction: mainsDirection, else the
 * scope's direction, else left to right.
 */
export function calculatePrimitive(scope: Scope, markups: readonly Markup[], cal: Calibration, opts: PieceOptions): PieceResult {
  const specs = scope.specifications as Specifications
  const empty = { productType: 'custom_pattern' as const, quantities: [], cells: [], runs: [] }
  const prim = readScopePrimitive(specs)
  if (prim === null) return { ...empty, blockers: ['a primitive'] }
  if ('error' in prim) return { ...empty, blockers: [prim.error] }
  const def = prim.definition
  const labelled = {
    ...empty, productLabel: def.name,
    layers: [{ id: 'pieces', name: 'Pieces', kind: 'primitive', draft: def.status === 'draft' }, { id: 'hardware', name: 'Hardware', kind: 'hardware', draft: def.status === 'draft' }],
  }
  const mine = markups.filter((m) => m.scopeId === scope.id)
  const pageDirections = opts.pageDirections ?? pageDirectionsFrom(specs)
  const areaDirections = opts.areaDirections ?? areaDirectionsFrom(specs)
  const stated = !(opts.scopeDirection == null && pageDirections.size === 0 && areaDirections.size === 0)
  const fallback: NormalizedDirection = [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }]
  const withDirections: PieceOptions = { ...opts, pageDirections, areaDirections, scopeDirection: opts.scopeDirection ?? fallback }
  const grouped = groupRegions(mine, cal, withDirections)
  if (grouped.length === 0) return { ...labelled, blockers: noGroups(mine) }
  const groups = grouped.map((g) => ({
    pageId: g.pageId, markupId: g.markupId, region: g.region, feetPerPoint: g.calibration.feetPerPoint, directionStated: stated,
    direction: { x: g.directionLine.b.x - g.directionLine.a.x, y: g.directionLine.b.y - g.directionLine.a.y },
  }))
  const laid = layoutPrimitive(prim, groups)
  const { shapes, ...summary } = laid
  const primitive = { ...summary, id: def.id, version: def.primitiveVersion, name: def.name, status: def.status }
  if (laid.blockers.length > 0) return { ...labelled, blockers: laid.blockers, primitive }
  const quantities: PieceQuantity[] = laid.skus.map((s) => ({
    itemKey: `pieces.${slugOf(s.sku)}`, label: s.sku, quantity: s.count, unit: 'EA', layer: 'Pieces',
    // A panel is counted each: its longer side, never linear feet.
    lengthInches: s.lengthInches, ...(s.panel === true ? {} : { linearFeet: s.linearFeet }),
  }))
  quantities.push({ itemKey: 'pieces.total', label: 'Pieces, total', quantity: laid.totalPieces, unit: 'EA', layer: 'Pieces', detail: true })
  quantities.push({ itemKey: 'pieces.lf', label: 'Pieces, linear feet', quantity: laid.totalLinearFeet, unit: 'LF', layer: 'Pieces', detail: true })
  for (const h of laid.hardware) quantities.push({ itemKey: `hardware.${h.key}`, label: h.label, quantity: h.qty, unit: h.unit ?? 'EA', layer: 'Hardware' })
  const draft = def.status === 'draft'
  return {
    ...labelled,
    blockers: [],
    shapes: shapes.map((sh) => {
      const look = GENERATORS[def.generator]?.look[sh.family]?.style
      const layerIndex = look === 'frame' ? 0 : look === 'main' || look === 'panel' ? 1 : 2
      return { pageId: sh.pageId, layer: look === 'frame' ? 'frame' : 'pieces', layerIndex, kind: 'polygon' as const, points: sh.points, cut: false }
    }),
    quantities,
    primitive,
    confidence: draft ? 'unverified' : 'verified',
    ...(draft ? { confidenceNote: `${def.name} is a draft primitive: the counts follow its parameters, but nobody has approved it yet` } : {}),
  }
}
