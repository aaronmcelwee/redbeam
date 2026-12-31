/**
 * Takeoff geometry in PDF points.
 *
 * Ported from okular-redbeam `part/redbeamscopepanel.cpp`:
 *   redbeamSignedPolygonAreaPdfPointsSquared
 *   redbeamPathAreaPdfPointsSquared
 *   redbeamPathPerimeterPdfPoints
 *   redbeamPolylineLengthPdfPoints
 *
 * The comments below are carried over from the C++ because they record bugs
 * that were found the hard way against real drawings. Do not "simplify" the
 * nesting-depth logic without reading them.
 */

export interface Point {
  x: number
  y: number
}

/** A closed ring. First and last point need not be duplicated. */
export type Polygon = Point[]

/**
 * A region: one or more rings. Rings at even nesting depth are material,
 * rings at odd nesting depth are openings (cutouts).
 *
 * This replaces QPainterPath. We keep explicit rings rather than a path object
 * because the Qt code had to fight QPainterPath::toFillPolygons() inserting
 * artificial bridge edges — see pathBoundaryPolygons in the original.
 */
export type Region = Polygon[]

/** Shoelace. Sign carries winding direction. */
export function signedPolygonArea(polygon: Polygon): number {
  if (polygon.length < 3) return 0
  let twiceArea = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!
    const b = polygon[(i + 1) % polygon.length]!
    twiceArea += a.x * b.y - b.x * a.y
  }
  return twiceArea * 0.5
}

/**
 * Even-odd point-in-polygon (ray casting).
 *
 * Replaces QPainterPath::contains(), which uses the same fill rule for a
 * single closed subpath.
 */
export function pointInPolygon(point: Point, polygon: Polygon): boolean {
  if (polygon.length < 3) return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i]!
    const pj = polygon[j]!
    const intersects =
      pi.y > point.y !== pj.y > point.y &&
      point.x < ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x
    if (intersects) inside = !inside
  }
  return inside
}

/**
 * Material area with openings removed.
 *
 * Summing signed areas does NOT work: the boolean-subtract that creates a
 * cutout does not reliably survive as reverse winding once rings are extracted,
 * so a naive sum ADDS every opening instead of removing it. Classify rings by
 * nesting depth instead: even depth is material, odd depth is an opening.
 * This also stays correct when one cutout splits a region into disjoint pieces.
 */
export function regionArea(region: Region): number {
  const rings = region.filter((r) => r.length >= 3)
  if (rings.length === 0) return 0
  if (rings.length === 1) return Math.abs(signedPolygonArea(rings[0]!))

  let area = 0
  for (let index = 0; index < rings.length; index++) {
    const ring = rings[index]!
    // Probe with a VERTEX, not an interior point. Rings produced by a boolean
    // op never cross, so a ring sits wholly inside or wholly outside every
    // other ring and any one of its vertices settles it. An interior point
    // would not: the natural interior point of an outer ring can land inside
    // that ring's own hole, which would count the outer ring as nested and
    // drive the whole region negative.
    const probe = ring[0]!
    let depth = 0
    for (let other = 0; other < rings.length; other++) {
      if (other !== index && pointInPolygon(probe, rings[other]!)) depth++
    }
    const magnitude = Math.abs(signedPolygonArea(ring))
    area += depth % 2 === 0 ? magnitude : -magnitude
  }
  return Math.max(0, area)
}

/** Perimeter of every ring in the region, each treated as closed. */
/**
 * Every edge of every ring, as a length — the closing edge included when the
 * ring is not already closed. Zero-length edges (a repeated point) are left
 * out, since nothing is cut for them.
 *
 * For trim. A length of trim is cut to an EDGE, not to a perimeter: a 25ft
 * wall in 10ft sticks is three sticks, and the two feet left over do not
 * carry round the corner to the next wall (Aaron, 2026-09-18). Summing the
 * perimeter and dividing once under-counts by a stick at most corners.
 */
export function regionEdgeLengths(region: Region): number[] {
  const edges: number[] = []
  for (const ring of region) {
    if (ring.length < 2) continue
    for (let i = 1; i < ring.length; i++) {
      const d = distance(ring[i - 1]!, ring[i]!)
      if (d > 0) edges.push(d)
    }
    const first = ring[0]!
    const last = ring[ring.length - 1]!
    if (first.x !== last.x || first.y !== last.y) {
      const d = distance(last, first)
      if (d > 0) edges.push(d)
    }
  }
  return edges
}

/**
 * The bend, in degrees, under which an outline's vertex does not end a length
 * of trim (see `trimEdges`).
 *
 * A curve reaches REDBEAM as short straight facets, from Bluebeam or from its
 * own tools, and cut facet by facet it took a length of trim per facet: 236
 * lengths of 10' for a Scottsdale ceiling whose curves want about 150. Aaron,
 * 2026-11-24, chose that a curve is one run. A facet turns a few degrees; a
 * corner, even a splayed one, turns far more, and still starts a new length.
 */
export const TRIM_SMOOTH_DEGREES = 20

/**
 * The edges trim is cut to, each as a polyline: every ring's edges in order,
 * the closing edge included, zero-length edges left out.
 *
 * A vertex where the outline turns by less than `smoothDegrees` joins the
 * two edges either side of it into one, so a curve drawn as facets can be a
 * single edge that one length runs on round; every other vertex is a corner,
 * where a length ends and the next edge starts its own. At 0 every vertex is
 * a corner, which is `regionEdgeLengths` exactly.
 */
export function trimEdges(region: Region, smoothDegrees = TRIM_SMOOTH_DEGREES): Point[][] {
  const out: Point[][] = []
  for (const drawn of region) {
    const ring: Point[] = []
    for (const p of drawn) if (ring.length === 0 || distance(ring[ring.length - 1]!, p) > 0) ring.push(p)
    if (ring.length > 1 && distance(ring[0]!, ring[ring.length - 1]!) === 0) ring.pop()
    const n = ring.length
    if (n < 2) continue
    const corner = (i: number): boolean => {
      if (!(smoothDegrees > 0)) return true
      const a = ring[(i - 1 + n) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!
      let turn = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)) * 180 / Math.PI
      if (turn > 180) turn = 360 - turn
      return turn >= smoothDegrees
    }
    // Start at a corner, so that no edge is split where the ring closes.
    let start = -1
    for (let i = 0; i < n && start < 0; i++) if (corner(i)) start = i
    if (start < 0) {
      // No corner anywhere, as round a circle: one edge, from the first vertex back to it.
      out.push([...ring, ring[0]!])
      continue
    }
    let edge: Point[] = [ring[start]!]
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n
      edge.push(ring[i]!)
      if (corner(i)) {
        out.push(edge)
        edge = [ring[i]!]
      }
    }
  }
  return out
}

/** A polyline's length, in its own units. */
export function pathLength(points: readonly Point[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1]!, points[i]!)
  return total
}

/** The lengths of `trimEdges`, for counting trim. */
export function trimEdgeLengths(region: Region, smoothDegrees = TRIM_SMOOTH_DEGREES): number[] {
  return trimEdges(region, smoothDegrees).map(pathLength)
}

/** Trim pieces for a set of edge lengths: each edge rounds up on its own. */
export function trimPiecesForEdges(edgeLengths: readonly number[], trimLength: number): number {
  if (!(trimLength > 0)) return 0
  let pieces = 0
  for (const edge of edgeLengths) pieces += Math.ceil(edge / trimLength - 1e-9)
  return pieces
}

export function regionPerimeter(region: Region): number {
  let perimeter = 0
  for (const ring of region) {
    if (ring.length < 2) continue
    for (let i = 1; i < ring.length; i++) {
      perimeter += distance(ring[i - 1]!, ring[i]!)
    }
    const first = ring[0]!
    const last = ring[ring.length - 1]!
    if (first.x !== last.x || first.y !== last.y) {
      perimeter += distance(last, first)
    }
  }
  return perimeter
}

/**
 * Length of an open polyline given in NORMALIZED page coordinates [0,1],
 * scaled to PDF points by the page box.
 */
export function polylineLength(points: Point[], pageWidth: number, pageHeight: number): number {
  if (points.length < 2) return 0
  let length = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    length += distance(
      { x: a.x * pageWidth, y: a.y * pageHeight },
      { x: b.x * pageWidth, y: b.y * pageHeight },
    )
  }
  return length
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/** PDF points squared -> square feet, at a given scale (drawing units per point). */
export function squarePointsToSquareFeet(areaPoints2: number, feetPerPoint: number): number {
  return areaPoints2 * feetPerPoint * feetPerPoint
}

/** PDF points -> linear feet. */
export function pointsToFeet(lengthPoints: number, feetPerPoint: number): number {
  return lengthPoints * feetPerPoint
}

/**
 * Shortest distance from `p` to the segment `a`-`b`.
 *
 * Used for hit-testing markup edges. Handles the degenerate zero-length
 * segment (a == b), which happens for a single-point count markup and for
 * duplicate vertices a user can create by clicking twice in the same spot.
 */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  // projection parameter, clamped to the segment
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/**
 * Nearest edge of a ring to `p`, as the index of the edge's FIRST vertex.
 * `closed` controls whether the last->first edge is considered.
 */
export function nearestEdge(
  p: Point,
  ring: Point[],
  closed: boolean,
): { index: number; distance: number } | null {
  if (ring.length < 2) return null
  let best = -1
  let bestD = Infinity
  const last = closed ? ring.length : ring.length - 1
  for (let i = 0; i < last; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const d = distanceToSegment(p, a, b)
    if (d < bestD) { bestD = d; best = i }
  }
  return best < 0 ? null : { index: best, distance: bestD }
}

/** The farthest apart any two corners are: a strip's length, however it is turned. */
export function widestSpan(rings: readonly (readonly Point[])[]): number {
  const pts = rings.flat()
  let widest = 0
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      widest = Math.max(widest, Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y))
    }
  }
  return widest
}
