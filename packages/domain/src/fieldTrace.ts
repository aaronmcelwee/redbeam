/**
 * Field tracing: the outline of a hatched or patterned field, read from the
 * pattern itself rather than from a line around it.
 *
 * A Revit RCP draws a wood-slat or baffle ceiling as tens of thousands of
 * short strokes and gives the field no closed boundary of its own: its edge is
 * wherever the strokes stop. The room tracer (trace.ts) floods the free space
 * between lines, so inside a hatch it has nowhere to go ("landed on drawing
 * content"). Hulls built from the strokes break wherever the strokes are
 * dashed: at every grid line, column line and panel joint.
 *
 * This reads the pattern the way an estimator does:
 *
 *   1. LINEWORK. The pattern's direction is the strongest stroke direction
 *      around the point the agent gives. Only strokes in that direction are
 *      drawn into a grid, so grid lines, dimensions, text and the walls at
 *      other angles never enter it.
 *   2. CLOSE then OPEN. The gap between strokes is measured where the agent
 *      pointed (the smallest close that makes the pattern solid), and the
 *      close is twice that, which also bridges the dash breaks. The open
 *      then removes stray single strokes in the same direction (a grid line,
 *      a dimension line) that are not a field.
 *   3. CUTOUTS. Holes left in the field (a column, a light trough, a shaft)
 *      are kept when they are bigger than `minCutoutPoints2`, smaller ones
 *      (a sprinkler symbol, a tag) are filled.
 *   4. THE RENDERED SHEET (optional). The same box as PDFium draws it. It
 *      checks what the linework cannot know: strokes painted over by a white
 *      masking region (Revit does this for shafts and bulkheads) look like
 *      pattern to the linework and blank on the sheet, so a blank patch the
 *      size of a cutout is cut out. And past each edge, if the rendered sheet
 *      shows the same density of ink as inside, the edge may be early and is
 *      reported. With no usable strokes at all (a pattern placed as an
 *      image, or a solid tone), the field is found from the rendered ink.
 *
 * All grid work is bounded by the grid: fixed-pass dilate/erode, one visit per
 * cell for labelling and flooding, and a contour walk that consumes edges.
 */

import { regionArea, type Point, type Polygon } from './geometry.js'
import { chainsOfPieces } from './symbols.js'
import { boundaryRings, drawSegment, simplifyRing } from './trace.js'

export interface FieldFrame { x0: number; y0: number; x1: number; y1: number }

/** The rendered sheet over exactly `frame`: RGBA (4 channels) or grey (1). */
export interface FieldImage {
  data: ArrayLike<number>
  width: number
  height: number
  channels: 1 | 4
}

export interface FieldTraceOptions {
  /** Grid cell in PDF points. Default: the finest that keeps the grid under `maxCells`, at least 0.75. */
  cellPoints?: number
  /** Default 6,000,000 cells. The cell grows rather than the frame shrinking. */
  maxCells?: number
  /** The pattern's stroke direction in page degrees (0..180, y down). Default: read at the seed. */
  angleDeg?: number
  /** How far a stroke may lean from the pattern direction. Default 2 degrees. */
  angleToleranceDeg?: number
  /** The spacing between the hatch's strokes, in points, when known: picks the direction whose strokes are that far apart. */
  strokeSpacingPoints?: number
  /** The widest break inside the pattern to bridge, in points. Default: twice the measured stroke gap. */
  bridgePoints?: number
  /** Parts of the pattern narrower than this are not field (a hatched wall, a neck between fields). Default 10 points. */
  minWidthPoints?: number
  /** Also return every other field of the same pattern in the frame. */
  all?: boolean
  /** Holes smaller than this (points squared) are filled. Default 100 (about 1.3 sq ft at 1:100). */
  minCutoutPoints2?: number
  /** With `all`: the smallest other field kept, points squared. Default 1% of the seed's field. */
  minFieldPoints2?: number
  /** Douglas-Peucker tolerance for the outline, points. Default: one cell. */
  simplifyPoints?: number
  /** The rendered sheet over the frame; see the module comment. */
  image?: FieldImage
  /**
   * Where the field ends across its strokes. 'wall' (default): where the
   * pattern's linework ends, which takes in wall and soffit lines drawn in
   * the same direction. 'hatch': at the last stroke of the hatch's own
   * spacing (`strokeSpacingPoints`, else read at the seed), so a band of
   * wall lines past it is left out.
   */
  edge?: 'wall' | 'hatch'
  /**
   * Fit the outline's stair steps to the drawn line they run along: a
   * slanted or curved edge the grid cuts into steps follows the line instead.
   * Only runs of three or more corners within a stroke gap of one drawn line
   * move, and nothing moves if the outline would cross itself.
   */
  fitEdges?: boolean
}

export interface FieldCutout {
  areaPoints2: number
  center: Point
  /** Cut because the rendered sheet is blank there, though the linework has strokes under it. */
  hidden?: boolean
}

export interface TracedField {
  /** Normalized rings, y down: the outer outline first, then each cutout. */
  rings: Polygon[]
  areaPoints2: number
  /** The field the seed point is in. */
  seed: boolean
  cutouts: FieldCutout[]
  /** Holes under `minCutoutPoints2` that were filled. */
  filledHoles: number
  /** A point well inside the field, normalized: a seed that traces this field again. */
  inside: Point
  /** What the rendered sheet says about this field, when it was given. */
  visual?: {
    /** Mean ink inside, 0 (white) to 1 (black). */
    insideInk: number
    /** Share of a band just outside the edge whose ink looks like the inside. 0 is a clean edge. */
    edgeContinues: number
    /** Share of the field the sheet shows blank. */
    blankInside: number
  }
}

export interface FieldTraceDiagnostics {
  source: 'linework' | 'image'
  angleDeg: number | null
  /** Strokes in the pattern direction, and all strokes read. */
  patternSegments: number
  segments: number
  /** The stroke gap measured at the seed, points. */
  strokeGapPoints: number
  bridgePoints: number
  cellPoints: number
  gridWidth: number
  gridHeight: number
  ms: number
  /** With edge 'hatch': the hatch's spacing used (points) and the strokes kept as hatch. */
  hatch?: { periodPoints: number; members: number; strokes: number }
  /** Read as a panel or tile grid, cell by cell: the module (points, along and across `angleDeg`) and the full panels drawn in the frame. */
  panelGrid?: { modulePoints: [number, number]; panels: number }
  /** With fitEdges: outline corners moved onto drawn lines. */
  fittedCorners?: number
  /** The strong stroke directions at the point, when there was a choice: retry with `angleDeg` if the wrong one was taken. */
  alternatives?: Array<{ angleDeg: number; strokeGapPoints: number | null; coversPoint: boolean; chosen: boolean }>
}

export type FieldTraceResult =
  | { ok: true; fields: TracedField[]; diagnostics: FieldTraceDiagnostics }
  | {
    ok: false
    reason: 'no-pattern' | 'seed-not-in-pattern' | 'seed-outside-frame' | 'empty-frame'
    message: string
    diagnostics: FieldTraceDiagnostics
  }

export interface FieldTraceInput {
  /** Flat x1,y1,x2,y2 in normalized page coordinates, y down. */
  segments: ArrayLike<number>
  page: { width: number; height: number }
  /** A point inside the field, normalized. */
  seed: Point
  /** The box searched, normalized. */
  frame: FieldFrame
  options?: FieldTraceOptions
  now?: () => number
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const defaultNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Smallest difference between two directions, in degrees (0..90). */
export function angleGap(a: number, b: number): number {
  const d = Math.abs((((a - b) % 180) + 180) % 180)
  return d > 90 ? 180 - d : d
}

/**
 * Dilation by a (2rx+1) x (2ry+1) box: separable, O(w*h) whatever the radii.
 * The grid is aligned with the pattern, so x runs along the strokes and y
 * across them, and the two radii mean different things.
 */
export function dilateXY(src: Uint8Array, w: number, h: number, rx: number, ry: number): Uint8Array {
  return spreadXY(src, w, h, rx, ry, false)
}

/**
 * Both morphology passes, a row at a time so memory is walked in order (a
 * sheet is millions of cells; going down columns was most of a trace's time).
 * `ofUnset` grows the unset cells instead and answers with the complement,
 * which is erosion without the two copies inverting the grid cost.
 */
function spreadXY(src: Uint8Array, w: number, h: number, rx: number, ry: number, ofUnset: boolean): Uint8Array {
  const n = w * h
  const on = ofUnset ? 0 : 1, off = ofUnset ? 1 : 0
  // `mid` holds 1 where a source cell (set, or unset when ofUnset) is within rx along the row.
  let mid: Uint8Array
  if (rx > 0) {
    mid = new Uint8Array(n)
    for (let y = 0; y < h; y++) {
      const row = y * w
      let last = -1 - rx
      for (let x = 0; x < w; x++) {
        if ((src[row + x] !== 0) !== ofUnset) last = x
        if (x - last <= rx) mid[row + x] = 1
      }
      last = w + rx
      for (let x = w - 1; x >= 0; x--) {
        if ((src[row + x] !== 0) !== ofUnset) last = x
        if (last - x <= rx) mid[row + x] = 1
      }
    }
  } else if (ofUnset) {
    mid = new Uint8Array(n)
    for (let i = 0; i < n; i++) mid[i] = src[i] ? 0 : 1
  } else {
    mid = src
  }
  const out = new Uint8Array(n)
  if (ry <= 0) {
    if (on === 1 && off === 0) { for (let i = 0; i < n; i++) out[i] = mid[i] ? 1 : 0 } else { for (let i = 0; i < n; i++) out[i] = mid[i] ? 0 : 1 }
    return out
  }
  if (off === 1) out.fill(1)
  const last = new Int32Array(w).fill(-1 - ry)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      if (mid[row + x]) last[x] = y
      if (y - last[x]! <= ry) out[row + x] = on
    }
  }
  last.fill(h + ry)
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      if (mid[row + x]) last[x] = y
      if (last[x]! - y <= ry) out[row + x] = on
    }
  }
  return out
}

/** Erosion as dilation of the complement; outside the grid reads as set, so a field running off the frame keeps its edge. */
export function erodeXY(src: Uint8Array, w: number, h: number, rx: number, ry: number): Uint8Array {
  return spreadXY(src, w, h, rx, ry, true)
}

const closeXY = (src: Uint8Array, w: number, h: number, rx: number, ry: number) => erodeXY(dilateXY(src, w, h, rx, ry), w, h, rx, ry)
const openXY = (src: Uint8Array, w: number, h: number, rx: number, ry: number) => dilateXY(erodeXY(src, w, h, rx, ry), w, h, rx, ry)

/**
 * Whether a circle of `r` cells fits inside the set cells. Unlike a square
 * erosion it answers the same however the shape is turned: a room hatched at
 * 45 degrees to its walls is as wide as one hatched along them (#276).
 * Every cell within `r` of the circle's middle must be set; outside the grid
 * is unset. Distances are exact (down each column first, then
 * along the row, no further than `r`).
 */
export function holdsCircle(src: Uint8Array, w: number, h: number, r: number): boolean {
  const down = new Int32Array(w * h)
  const cap = r + 1
  for (let x = 0; x < w; x++) {
    let d = 0
    for (let y = 0; y < h; y++) { d = src[y * w + x] ? Math.min(cap, d + 1) : 0; down[y * w + x] = d }
    d = 0
    for (let y = h - 1; y >= 0; y--) { d = src[y * w + x] ? Math.min(cap, d + 1) : 0; if (d < down[y * w + x]!) down[y * w + x] = d }
  }
  for (let y = 0; y < h; y++) {
    for (let x = r; x < w - r; x++) {
      if (down[y * w + x]! < cap) continue
      let fits = true
      for (let k = 1; k <= r && fits; k++) {
        const dl = down[y * w + x - k]!, dr = down[y * w + x + k]!
        const d = dl < dr ? dl : dr
        if (d * d + k * k <= r * r) fits = false
      }
      if (fits) return true
    }
  }
  return false
}

/** 4-connected labels of set cells. Returns labels (0 = unset) and each label's cell count. */
export function labelCells(mask: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h)
  const sizes: number[] = [0]
  const stack = new Int32Array(w * h)
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]) continue
    const id = sizes.length
    let top = 0
    let count = 0
    stack[top++] = start
    labels[start] = id
    while (top > 0) {
      const i = stack[--top]!
      count++
      const x = i % w
      if (x > 0 && mask[i - 1] && !labels[i - 1]) { labels[i - 1] = id; stack[top++] = i - 1 }
      if (x < w - 1 && mask[i + 1] && !labels[i + 1]) { labels[i + 1] = id; stack[top++] = i + 1 }
      if (i >= w && mask[i - w] && !labels[i - w]) { labels[i - w] = id; stack[top++] = i - w }
      if (i < w * (h - 1) && mask[i + w] && !labels[i + w]) { labels[i + w] = id; stack[top++] = i + w }
    }
    sizes.push(count)
  }
  return { labels, sizes }
}

/** Mean of `v` over a (2r+1)^2 box at every cell, from a summed-area table. */
function boxMean(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const sat = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += v[y * w + x]!
      sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1]! + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1)
      const s = sat[yb * (w + 1) + xb]! - sat[ya * (w + 1) + xb]! - sat[yb * (w + 1) + xa]! + sat[ya * (w + 1) + xa]!
      out[y * w + x] = s / ((yb - ya) * (xb - xa))
    }
  }
  return out
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = values.slice().sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

/**
 * The strongest stroke directions around the seed: a histogram in half-degree
 * bins, each stroke weighted by its length up to `capPoints`, so thousands of
 * short hatch strokes outweigh the one long wall beside them. Up to three
 * peaks at least 5 degrees apart, strongest first.
 */
export function patternAngles(
  segs: Float64Array, n: number, sx: number, sy: number, radius: number, capPoints: number,
): { angles: Array<{ angle: number; weight: number }>; count: number } {
  const bins = new Float64Array(360)
  let count = 0
  for (let i = 0; i < n; i++) {
    const ax = segs[i * 4]!, ay = segs[i * 4 + 1]!, bx = segs[i * 4 + 2]!, by = segs[i * 4 + 3]!
    const mx = (ax + bx) / 2 - sx, my = (ay + by) / 2 - sy
    if (mx * mx + my * my > radius * radius) continue
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 0.2) continue
    let a = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
    a = ((a % 180) + 180) % 180
    bins[Math.min(359, Math.floor(a * 2))] = bins[Math.min(359, Math.floor(a * 2))]! + Math.min(len, capPoints)
    count++
  }
  const smooth = new Float64Array(360)
  for (let b = 0; b < 360; b++) for (let k = -2; k <= 2; k++) smooth[b] = smooth[b]! + bins[(b + k + 360) % 360]!
  const angles: Array<{ angle: number; weight: number }> = []
  const taken = new Uint8Array(360)
  for (let pick = 0; pick < 3; pick++) {
    let best = -1, bestW = 0
    for (let b = 0; b < 360; b++) if (!taken[b] && smooth[b]! > bestW) { bestW = smooth[b]!; best = b }
    if (best < 0) break
    // Weighted mean inside the peak, unwrapped around it.
    let sw = 0, sa = 0
    for (let k = -2; k <= 2; k++) {
      const wgt = bins[(best + k + 360) % 360]!
      sw += wgt
      sa += wgt * ((best + k) / 2 + 0.25)
    }
    angles.push({ angle: (((sw > 0 ? sa / sw : best / 2) % 180) + 180) % 180, weight: bestW })
    for (let k = -10; k <= 10; k++) taken[(best + k + 360) % 360] = 1
  }
  return { angles, count }
}

/** A grid aligned with the pattern: x along the strokes, y across them. */
interface PatternGrid {
  cos: number
  sin: number
  u0: number
  v0: number
  w: number
  h: number
  c: number
}

function patternGrid(angleDeg: number, box: { x0: number; y0: number; x1: number; y1: number }, c: number): PatternGrid {
  const cos = Math.cos((angleDeg * Math.PI) / 180), sin = Math.sin((angleDeg * Math.PI) / 180)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (const [x, y] of [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as const) {
    const u = x * cos + y * sin, v = -x * sin + y * cos
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
  }
  // Cells on a lattice fixed to the page, not to the box: the same field
  // traced in a bigger or smaller box lands on the same cells (Coinbase
  // blind test, 2026-11-27: one field read 5,687.86 and 5,527.37 sf).
  u0 = Math.floor(u0 / c) * c
  v0 = Math.floor(v0 / c) * c
  return { cos, sin, u0, v0, w: Math.max(1, Math.ceil((u1 - u0) / c)), h: Math.max(1, Math.ceil((v1 - v0) / c)), c }
}

const gridX = (g: PatternGrid, x: number, y: number) => (x * g.cos + y * g.sin - g.u0) / g.c
const gridY = (g: PatternGrid, x: number, y: number) => (-x * g.sin + y * g.cos - g.v0) / g.c
/** Page point (points) of a grid position (cell units, corners at integers). */
function gridPoint(g: PatternGrid, gx: number, gy: number): Point {
  const u = g.u0 + gx * g.c, v = g.v0 + gy * g.c
  return { x: u * g.cos - v * g.sin, y: u * g.sin + v * g.cos }
}

/** Which cells of the grid fall inside the box (points). */
function boxCells(g: PatternGrid, box: { x0: number; y0: number; x1: number; y1: number }): Uint8Array {
  const m = new Uint8Array(g.w * g.h)
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const p = gridPoint(g, x + 0.5, y + 0.5)
      if (p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1) m[y * g.w + x] = 1
    }
  }
  return m
}

/** The rendered sheet as ink on the grid (0 white, 1 black): each cell reads the pixel under its centre. */
function inkOnGrid(img: FieldImage, g: PatternGrid, box: { x0: number; y0: number; x1: number; y1: number }): Float32Array {
  const ink = new Float32Array(g.w * g.h)
  const sx = img.width / (box.x1 - box.x0), sy = img.height / (box.y1 - box.y0)
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const p = gridPoint(g, x + 0.5, y + 0.5)
      const px = Math.floor((p.x - box.x0) * sx), py = Math.floor((p.y - box.y0) * sy)
      if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue
      const at = (py * img.width + px) * img.channels
      const lum = img.channels === 1 ? img.data[at]!
        : 0.299 * img.data[at]! + 0.587 * img.data[at + 1]! + 0.114 * img.data[at + 2]!
      ink[y * g.w + x] = 1 - lum / 255
    }
  }
  return ink
}

/**
 * The strokes of a hatch: family strokes that sit one hatch spacing from
 * another, in chains of at least four. A wall or soffit line drawn in the
 * same direction is off the hatch's spacing and joins no chain, or only the
 * last stroke of one (the hatch's own edge line).
 *
 * The spacing is `period` when given, else read at the seed: the smallest
 * step at which nearly every stroke near the point has another (a baffle
 * drawn as two lines has steps of its thickness and of the gap, and only
 * their sum repeats everywhere).
 */
export function hatchMembers(
  segs: Float64Array, nSeg: number, angleDeg: number, inFamily: (i: number, a0: number) => boolean,
  box: { x0: number; y0: number; x1: number; y1: number }, sx: number, sy: number, period?: number,
): { period: number; members: number[]; strokes: number } | null {
  const a = (angleDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  const idx: number[] = [], u0: number[] = [], u1: number[] = [], vv: number[] = [], slope: number[] = [], vAt0: number[] = []
  for (let i = 0; i < nSeg; i++) {
    const ax = segs[i * 4]!, ay = segs[i * 4 + 1]!, bx = segs[i * 4 + 2]!, by = segs[i * 4 + 3]!
    if (Math.max(ax, bx) < box.x0 || Math.min(ax, bx) > box.x1 || Math.max(ay, by) < box.y0 || Math.min(ay, by) > box.y1) continue
    if (!inFamily(i, angleDeg)) continue
    const ua = ax * cos + ay * sin, ub = bx * cos + by * sin
    const va = -ax * sin + ay * cos, vb = -bx * sin + by * cos
    // A stroke leans a little off the direction read; compare strokes where they overlap, not at their middles.
    const k = Math.abs(ub - ua) > 1e-9 ? (vb - va) / (ub - ua) : 0
    idx.push(i); u0.push(Math.min(ua, ub)); u1.push(Math.max(ua, ub)); vv.push((va + vb) / 2); slope.push(k); vAt0.push(va - k * ua)
  }
  const vAtU = (k: number, u: number) => vAt0[k]! + slope[k]! * u
  const n = idx.length
  if (n < 4) return null
  const su = sx * cos + sy * sin, sv = -sx * sin + sy * cos
  let P = period !== undefined && period > 0 ? period : 0
  if (P === 0) {
    // Strokes across the point, within a few dozen points of it.
    const near = [...new Set(vv.map((_, k) => k).filter((k) => u0[k]! <= su && u1[k]! >= su).map((k) => vAtU(k, su)).filter((v) => Math.abs(v - sv) <= 60).map((v) => Math.round(v / 0.1) * 0.1))].sort((x, y) => x - y)
    if (near.length < 6) return null
    const hasAt = (v: number) => {
      let lo = 0, hi = near.length
      while (lo < hi) { const m = (lo + hi) >> 1; if (near[m]! < v - 0.15) lo = m + 1; else hi = m }
      return lo < near.length && near[lo]! <= v + 0.15
    }
    const scores: Array<[number, number]> = []
    let best = 0
    for (let d = 1; d <= 40; d += 0.02) {
      let hit = 0
      for (const v of near) if (v + d <= near[near.length - 1]! + 0.15 && hasAt(v + d)) hit++
      const reach = near.filter((v) => v + d <= near[near.length - 1]! + 0.15).length
      const sc = reach >= 4 ? hit / reach : 0
      scores.push([d, sc])
      if (sc > best) best = sc
    }
    if (best < 0.6) return null
    const first = scores.find(([, sc]) => sc >= 0.9 * best)
    if (first === undefined) return null
    // The peak around the first good step, weighted.
    let sw = 0, sd = 0
    for (const [d, sc] of scores) if (Math.abs(d - first[0]) <= 0.2 && sc >= 0.8 * best) { sw += sc; sd += sc * d }
    P = sw > 0 ? sd / sw : first[0]
  }
  const tol = Math.max(0.12, 0.035 * P)
  const order = Array.from({ length: n }, (_, k) => k).sort((x, y) => vv[x]! - vv[y]!)
  const sorted = order.map((k) => vv[k]!)
  const parent = Int32Array.from({ length: n }, (_, k) => k)
  const find = (k: number): number => { while (parent[k] !== k) { parent[k] = parent[parent[k]!]!; k = parent[k]! } return k }
  // Middles of long strokes lean apart; look wide by them, then check where the two overlap.
  let lean = 0
  for (let k = 0; k < n; k++) lean = Math.max(lean, Math.abs(slope[k]!) * (u1[k]! - u0[k]!) / 2)
  const wide = tol + 2 * Math.min(lean, 20)
  for (let r = 0; r < n; r++) {
    const k = order[r]!, want = vv[k]! + P
    let lo = 0, hi = n
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m]! < want - wide) lo = m + 1; else hi = m }
    for (let q = lo; q < n && sorted[q]! <= want + wide; q++) {
      const j = order[q]!
      const a0 = Math.max(u0[k]!, u0[j]!), a1 = Math.min(u1[k]!, u1[j]!)
      if (a1 - a0 <= 0) continue
      const um = (a0 + a1) / 2
      if (Math.abs(vAtU(j, um) - vAtU(k, um) - P) > tol) continue
      const rk = find(k), rj = find(j)
      if (rk !== rj) parent[rk] = rj
    }
  }
  // A chain of four or more distinct lines across: the hatch.
  const lines = new Map<number, Set<number>>()
  for (let k = 0; k < n; k++) {
    const root = find(k)
    const set = lines.get(root) ?? new Set<number>()
    set.add(Math.round(vv[k]! / tol))
    lines.set(root, set)
  }
  const members: number[] = []
  for (let k = 0; k < n; k++) if ((lines.get(find(k))?.size ?? 0) >= 4) members.push(idx[k]!)
  if (members.length === 0) return null
  return { period: P, members, strokes: n }
}

/** Nearest point on segment (ax,ay)-(bx,by) to p, and its distance. */
function nearestOn(px: number, py: number, ax: number, ay: number, bx: number, by: number): { x: number; y: number; d: number } {
  const dx = bx - ax, dy = by - ay
  const L2 = dx * dx + dy * dy
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
  const x = ax + t * dx, y = ay + t * dy
  return { x, y, d: Math.hypot(px - x, py - y) }
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

function selfCrosses(ring: Polygon): boolean {
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const a = ring[i]!, b = ring[(i + 1) % n]!
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsCross(a, b, ring[j]!, ring[(j + 1) % n]!)) return true
    }
  }
  return false
}

/** Where two drawn segments meet, when both are drawn at least to within a point of it. */
function drawnCorner(lines: Float64Array, a: number, b: number): Point | null {
  const ax = lines[a * 4]!, ay = lines[a * 4 + 1]!, bx = lines[b * 4]!, by = lines[b * 4 + 1]!
  const ux = lines[a * 4 + 2]! - ax, uy = lines[a * 4 + 3]! - ay, vx = lines[b * 4 + 2]! - bx, vy = lines[b * 4 + 3]! - by
  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy), cross = ux * vy - uy * vx
  if (lu === 0 || lv === 0 || Math.abs(cross) < 0.1 * lu * lv) return null
  const t = ((bx - ax) * vy - (by - ay) * vx) / cross, q = ((bx - ax) * uy - (by - ay) * ux) / cross
  if (t < -1 / lu || t > 1 + 1 / lu || q < -1 / lv || q > 1 + 1 / lv) return null
  return { x: ax + t * ux, y: ay + t * uy }
}

/** Whether the corner at `x` where lines `a` and `b` meet is drawn cut off: a line from one to the other within `reach` of it. */
function drawnBevel(lines: Float64Array, a: number, b: number, x: Point, reach: number): boolean {
  const on = (px: number, py: number, k: number) => nearestOn(px, py, lines[k * 4]!, lines[k * 4 + 1]!, lines[k * 4 + 2]!, lines[k * 4 + 3]!).d <= 1
  const off = (px: number, py: number) => { const d = Math.hypot(px - x.x, py - x.y); return d > 1 && d <= reach }
  for (let k = 0; k < lines.length / 4; k++) {
    if (k === a || k === b) continue
    const px = lines[k * 4]!, py = lines[k * 4 + 1]!, qx = lines[k * 4 + 2]!, qy = lines[k * 4 + 3]!
    if (!off(px, py) || !off(qx, qy)) continue
    if ((on(px, py, a) && on(qx, qy, b) && !on(px, py, b) && !on(qx, qy, a)) || (on(px, py, b) && on(qx, qy, a) && !on(px, py, a) && !on(qx, qy, b))) return true
  }
  return false
}

/**
 * The strokes of a crosshatch's other directions: near the point, a family
 * at another angle spaced like the pattern itself. They end at the field's
 * edge as the pattern's own strokes do, so an edge fitted to them is a
 * sawtooth along the stroke ends (#247, #279). Only strokes on the family's
 * spacing are taken: a wall or soffit line in the same direction is not.
 */
function crossHatchStrokes(
  segs: Float64Array, nSeg: number, angle: number, gapPoints: number, inFamily: (i: number, a0: number) => boolean,
  box: { x0: number; y0: number; x1: number; y1: number }, sx: number, sy: number,
): Set<number> {
  const out = new Set<number>()
  for (let radius = 20; radius <= 640; radius *= 2) {
    const near = patternAngles(segs, nSeg, sx, sy, radius, 40)
    if (near.count < 24) continue
    for (const { angle: other } of near.angles) {
      if (angleGap(other, angle) < 5) continue
      const lat = hatchMembers(segs, nSeg, other, inFamily, box, sx, sy)
      if (lat !== null && lat.period <= 2 * gapPoints) for (const i of lat.members) out.add(i)
    }
    break
  }
  return out
}

/**
 * The outline's corners moved onto the drawn lines they sit along (Coinbase
 * blind test #10: a slanted glazing line and a rotunda traced as stairs).
 * Each corner within `tol` of a line is a candidate; only runs of three or
 * more neighbouring candidates whose fitted points stay as far apart as the
 * corners were move. A run on a curve fits too, each corner to its own
 * piece of the curve. Nothing moves if the ring would cross itself.
 *
 * `cornerReach` > 0 also puts back corners the trace cut off: on a hatch at
 * 45 degrees to its field, the open bevels every corner (#247, #279). Where
 * the ring steps from one drawn line to another and both are drawn to where
 * they meet, no further than `cornerReach` away, the meeting point goes in. A
 * bevel that is really drawn stays.
 */
export function fitRingToLines(ring: Polygon, lines: Float64Array, tol: number, cornerReach = 0): { ring: Polygon; moved: number } {
  const n = ring.length, m = lines.length / 4
  if (n < 4 || m === 0) return { ring, moved: 0 }
  const seg: number[] = []
  const fit: Array<Point | null> = ring.map((p) => {
    let best: { x: number; y: number; d: number } | null = null
    let at = -1
    for (let k = 0; k < m; k++) {
      const ax = lines[k * 4]!, ay = lines[k * 4 + 1]!, bx = lines[k * 4 + 2]!, by = lines[k * 4 + 3]!
      if (Math.min(ax, bx) - tol > p.x || Math.max(ax, bx) + tol < p.x || Math.min(ay, by) - tol > p.y || Math.max(ay, by) + tol < p.y) continue
      const q = nearestOn(p.x, p.y, ax, ay, bx, by)
      if (q.d <= tol && (best === null || q.d < best.d)) { best = q; at = k }
    }
    seg.push(at)
    return best === null ? null : { x: best.x, y: best.y }
  })
  /** Two drawn segments that are one line: the same one, or end to end (a curve drawn in pieces). */
  const joined = (a: number, b: number): boolean => {
    if (a === b) return true
    for (const [p, q] of [[0, 0], [0, 2], [2, 0], [2, 2]] as const) {
      if (Math.hypot(lines[a * 4 + p]! - lines[b * 4 + q]!, lines[a * 4 + p + 1]! - lines[b * 4 + q + 1]!) <= 0.5) return true
    }
    // Collinear pieces of one straight line with a gap (a dashed or broken line).
    const ax = lines[a * 4 + 2]! - lines[a * 4]!, ay = lines[a * 4 + 3]! - lines[a * 4 + 1]!
    const bx = lines[b * 4 + 2]! - lines[b * 4]!, by = lines[b * 4 + 3]! - lines[b * 4 + 1]!
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by)
    if (la === 0 || lb === 0 || Math.abs(ax * by - ay * bx) / (la * lb) > 0.01) return false
    return nearestOn(lines[b * 4]!, lines[b * 4 + 1]!, lines[a * 4]! - ax * 1e3, lines[a * 4 + 1]! - ay * 1e3, lines[a * 4 + 2]! + ax * 1e3, lines[a * 4 + 3]! + ay * 1e3).d <= 0.25
  }
  const ok = (i: number) => {
    const j = (i + 1) % n
    return fit[i] != null && fit[j] != null && joined(seg[i]!, seg[j]!)
  }
  const take = new Uint8Array(n)
  // Runs of linked candidates, around the ring.
  let start = 0
  while (start < n && ok((start - 1 + n) % n)) start++
  if (start === n) { for (let i = 0; i < n; i++) if (fit[i] !== null) take[i] = 1 } else {
    for (let k = 0; k < n;) {
      const i0 = (start + k) % n
      if (fit[i0] === null) { k++; continue }
      let len = 1
      while (k + len < n && ok((start + k + len - 1) % n)) len++
      if (len >= 3) for (let q = 0; q < len; q++) take[(start + k + q) % n] = 1
      k += len
    }
  }
  let moved = 0
  const out = ring.map((p, i) => { if (take[i] && fit[i] !== null) { moved++; return fit[i]! } return p })
  if (moved === 0 || selfCrosses(out)) return { ring, moved: 0 }
  if (!(cornerReach > 0)) return { ring: out, moved }
  const squared: Polygon = []
  const from = take.indexOf(1)
  for (let k = 0; k < n;) {
    const i = (from + k) % n
    squared.push(out[i]!)
    // On to the next corner on a line; what lies between is the bevel, if the lines meet past it.
    let step = 1
    if (take[i]) {
      while (step < n && !take[(i + step) % n]) step++
      const j = (i + step) % n
      const x = i === j || seg[i] === seg[j] ? null : drawnCorner(lines, seg[i]!, seg[j]!)
      let bevel = x !== null
      for (let q = 0; bevel && q <= step; q++) {
        const p = out[(i + q) % n]!, d = Math.hypot(x!.x - p.x, x!.y - p.y)
        if (d > cornerReach || (d < 1e-6 && (q === 0 || q === step))) bevel = false
      }
      if (bevel && !drawnBevel(lines, seg[i]!, seg[j]!, x!, cornerReach)) { squared.push(x!); k += step; continue }
    }
    k++
  }
  return { ring: selfCrosses(squared) ? out : squared, moved }
}

/** A panel or tile grid's cells as a field: the set cells, the module (points, along and across the pattern direction) and the panels counted. */
interface PanelField { solid: Uint8Array; module: [number, number]; panels: number }

/** Lines closer than this are one drawn line (a tee's two edges); a wall's two faces are further apart. Points. */
const ONE_LINE_POINTS = 1.5
/** A grid whose panels are narrower than this is a hatch: its strokes close into a solid without reaching over a border. Points. */
const MIN_PANEL_POINTS = 10

/**
 * The field of a panel or tile grid, read from its cells (#287).
 *
 * Closing strokes works while they are a few points apart. A grid of 30 x 51
 * inch panels at 1/8" has them 22 points apart, and a close that joins those
 * also reaches across a gypsum border or a wall into the next room. A grid
 * needs no close: its lines cross, so every panel is a closed cell. The
 * module is the cell size that repeats around the point; the field is the
 * cells no bigger than that which share a line with one another. A border or
 * a corridor is one long cell, and stops it.
 *
 * `ink` is every drawn line on the grid, whatever its direction; `strokes`
 * the lines along and across the pattern, in grid cells. Null when the point
 * is not in such a grid: strokes with nothing crossing them, a cell size that
 * does not repeat both ways, a panel too small, or a pattern whose lines run
 * on past its last whole cell with nothing drawn to close it.
 */
function panelField(ink: Uint8Array, g: PatternGrid, sgx: number, sgy: number, strokes: number[]): PanelField | null {
  const { w, h, c } = g
  if (sgx < 0 || sgy < 0 || sgx >= w || sgy >= h) return null
  const { labels, sizes } = labelCells(closeXY(ink, w, h, 1, 1).map((v) => (v ? 0 : 1)), w, h)
  const n = sizes.length
  const box = new Int32Array(n * 4)
  for (let l = 1; l < n; l++) { box[l * 4] = w; box[l * 4 + 1] = h; box[l * 4 + 2] = -1; box[l * 4 + 3] = -1 }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x]! * 4
      if (l === 0) continue
      if (x < box[l]!) box[l] = x
      if (y < box[l + 1]!) box[l + 1] = y
      if (x > box[l + 2]!) box[l + 2] = x
      if (y > box[l + 3]!) box[l + 3] = y
    }
  }
  const wide = (l: number) => box[l * 4 + 2]! - box[l * 4]! + 1
  const tall = (l: number) => box[l * 4 + 3]! - box[l * 4 + 1]! + 1
  const midX = (l: number) => (box[l * 4]! + box[l * 4 + 2]!) / 2
  const midY = (l: number) => (box[l * 4 + 1]! + box[l * 4 + 3]!) / 2
  const isRect = (l: number) => sizes[l]! >= 0.85 * wide(l) * tall(l)

  // The module: of the rectangles around the point, the size that covers the most.
  const reach = 200 / c, least = MIN_PANEL_POINTS / c, slack = 2
  const near: number[] = []
  for (let l = 1; l < n; l++) {
    if (wide(l) >= least && tall(l) >= least && Math.abs(midX(l) - sgx) <= reach && Math.abs(midY(l) - sgy) <= reach && isRect(l)) near.push(l)
  }
  let mw = 0, mh = 0, best = 0
  for (const pivot of near) {
    const same = near.filter((l) => Math.abs(wide(l) - wide(pivot)) <= slack && Math.abs(tall(l) - tall(pivot)) <= slack)
    const covers = same.length * wide(pivot) * tall(pivot)
    if (same.length < 4 || covers <= best) continue
    // Repeats both ways: a row of rooms or a ladder of joists is not a grid.
    const across = (at: (l: number) => number, step: number) => { const v = same.map(at); return Math.max(...v) - Math.min(...v) >= 0.4 * step }
    if (!across(midX, wide(pivot)) || !across(midY, tall(pivot))) continue
    best = covers
    mw = median(same.map(wide)); mh = median(same.map(tall))
  }
  if (best === 0) return null

  // A panel, part of one, or two run together where a light takes the line between them.
  const pair = (a: number, b: number) =>
    (Math.abs(a - 2 * mw) <= slack + 1 && Math.abs(b - mh) <= slack) || (Math.abs(a - mw) <= slack && Math.abs(b - 2 * mh) <= slack + 1)
  const isPanel = Uint8Array.from({ length: n }, (_, l) =>
    (l > 0 && ((wide(l) <= mw + slack && tall(l) <= mh + slack) || (isRect(l) && pair(wide(l), tall(l)))) ? 1 : 0))
  const cells = new Uint8Array(w * h)
  for (let i = 0; i < cells.length; i++) cells[i] = isPanel[labels[i]!]!
  const join = Math.max(1, Math.floor(ONE_LINE_POINTS / c))
  const solid = closeXY(cells, w, h, join, join)

  // The point's own field must be a grid too, not one panel-sized box beside it.
  const field = labelCells(solid, w, h)
  let at = field.labels[sgy * w + sgx]!
  for (let d = 1; at === 0 && d <= join + 1; d++) {
    for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) {
      const x = sgx + dx, y = sgy + dy
      if (at === 0 && x >= 0 && y >= 0 && x < w && y < h) at = field.labels[y * w + x]!
    }
  }
  if (at === 0 || field.sizes[at]! < 4 * mw * mh) return null

  // Lines that run on past the field into the open: its last cells are not closed, so the strokes say where it ends.
  const mine = new Uint8Array(w * h)
  for (let i = 0; i < mine.length; i++) mine[i] = field.labels[i] === at ? 1 : 0
  const edge = dilateXY(mine, w, h, join + 2, join + 2)
  let through = 0, runOn = 0
  for (let k = 0; k < strokes.length; k += 4) {
    const x0 = strokes[k]!, y0 = strokes[k + 1]!, dx = strokes[k + 2]! - x0, dy = strokes[k + 3]! - y0
    const steps = Math.ceil(Math.hypot(dx, dy))
    if (steps === 0) continue
    const sideX = Math.round((-dy / steps) * (join + 2)), sideY = Math.round((dx / steps) * (join + 2))
    let deep = 0, past = 0
    for (let q = 0; q <= steps; q++) {
      const x = Math.floor(x0 + (dx * q) / steps), y = Math.floor(y0 + (dy * q) / steps)
      const has = (m: Uint8Array, px: number, py: number) => px >= 0 && py >= 0 && px < w && py < h && m[py * w + px] === 1
      if (has(mine, x + sideX, y + sideY) && has(mine, x - sideX, y - sideY)) deep++
      else if (!has(edge, x, y)) past++
    }
    if (deep < 0.3 * Math.min(mw, mh)) continue
    through++
    if (past > 0.2 * Math.min(mw, mh)) runOn++
  }
  if (runOn > 0.25 * through) return null

  // A light drawn across two panels leaves a hole just their size.
  const holes = labelCells(solid.map((v) => (v ? 0 : 1)), w, h)
  const hb = new Int32Array(holes.sizes.length * 4)
  for (let l = 1; l < holes.sizes.length; l++) { hb[l * 4] = w; hb[l * 4 + 1] = h; hb[l * 4 + 2] = -1; hb[l * 4 + 3] = -1 }
  for (let i = 0; i < holes.labels.length; i++) {
    const l = holes.labels[i]! * 4
    if (l === 0) continue
    const x = i % w, y = (i - x) / w
    if (x < hb[l]!) hb[l] = x
    if (y < hb[l + 1]!) hb[l + 1] = y
    if (x > hb[l + 2]!) hb[l + 2] = x
    if (y > hb[l + 3]!) hb[l + 3] = y
  }
  const fill = Uint8Array.from({ length: holes.sizes.length }, (_, l) => {
    if (l === 0) return 0
    const a = hb[l * 4 + 2]! - hb[l * 4]! + 1, b = hb[l * 4 + 3]! - hb[l * 4 + 1]! + 1
    return holes.sizes[l]! >= 0.85 * a * b && pair(a, b) ? 1 : 0
  })
  let panels = 0
  for (let i = 0; i < solid.length; i++) if (fill[holes.labels[i]!]) solid[i] = 1
  for (let l = 1; l < n; l++) if (Math.abs(wide(l) - mw) <= slack && Math.abs(tall(l) - mh) <= slack && isRect(l)) panels++
  return { solid, module: [Math.round((mw + 1) * c * 10) / 10, Math.round((mh + 1) * c * 10) / 10], panels }
}

/**
 * Building grid lines drawn in the pattern's own direction: centre lines
 * (long, short, long, short) that run on past the strokes beside them. One
 * that lies within a stroke gap of the field's edge would be closed into the
 * field, and carry it on to the wall past it (#229). A hatch that is itself
 * made of such lines has another beside each one, and keeps them all. Plain
 * dashes stay: a soffit's hidden edge is drawn that way, and may be the
 * field's real edge.
 */
function gridLineStrokes(
  segs: Float64Array, nSeg: number, angleDeg: number, gapPoints: number, inFamily: (i: number, a0: number) => boolean,
  box: { x0: number; y0: number; x1: number; y1: number },
): Set<number> {
  const a = (angleDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  const idx: number[] = []
  const strokes: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  for (let i = 0; i < nSeg; i++) {
    const x1 = segs[i * 4]!, y1 = segs[i * 4 + 1]!, x2 = segs[i * 4 + 2]!, y2 = segs[i * 4 + 3]!
    if (Math.max(x1, x2) < box.x0 || Math.min(x1, x2) > box.x1 || Math.max(y1, y2) < box.y0 || Math.min(y1, y2) > box.y1) continue
    if (!inFamily(i, angleDeg)) continue
    idx.push(i); strokes.push({ x1, y1, x2, y2 })
  }
  const out = new Set<number>()
  const chains = chainsOfPieces(strokes).map((ch) => {
    const { x1, y1, x2, y2 } = ch.line
    const ua = x1 * cos + y1 * sin, ub = x2 * cos + y2 * sin
    return { u0: Math.min(ua, ub), u1: Math.max(ua, ub), v: (-x1 * sin + y1 * cos - x2 * sin + y2 * cos) / 2, own: new Set(ch.strokes) }
  })
  for (const ch of chains) {
    const beside = (o: { u0: number; u1: number; v: number }, reach: number) =>
      Math.abs(o.v - ch.v) <= reach && Math.min(o.u1, ch.u1) - Math.max(o.u0, ch.u0) > 0
    // The same line's pieces past a break are this line, not one beside it.
    if (chains.some((o) => o !== ch && Math.abs(o.v - ch.v) > 1.5 && beside(o, 2.5 * gapPoints))) continue
    let lo = Infinity, hi = -Infinity
    strokes.forEach((s, k) => {
      if (ch.own.has(k)) return
      const ua = s.x1 * cos + s.y1 * sin, ub = s.x2 * cos + s.y2 * sin
      const o = { u0: Math.min(ua, ub), u1: Math.max(ua, ub), v: (-s.x1 * sin + s.y1 * cos - s.x2 * sin + s.y2 * cos) / 2 }
      if (!beside(o, 1.5 * gapPoints)) return
      if (o.u0 < lo) lo = o.u0
      if (o.u1 > hi) hi = o.u1
    })
    if (hi < lo || !(ch.u0 < lo - 2 * gapPoints || ch.u1 > hi + 2 * gapPoints)) continue
    for (const k of ch.own) out.add(idx[k]!)
  }
  return out
}

export function traceField(input: FieldTraceInput): FieldTraceResult {
  const now = input.now ?? defaultNow
  const t0 = now()
  const o = input.options ?? {}
  const pageW = input.page.width > 0 ? input.page.width : 1
  const pageH = input.page.height > 0 ? input.page.height : 1
  const box = {
    x0: clamp(Math.min(input.frame.x0, input.frame.x1), 0, 1) * pageW, y0: clamp(Math.min(input.frame.y0, input.frame.y1), 0, 1) * pageH,
    x1: clamp(Math.max(input.frame.x0, input.frame.x1), 0, 1) * pageW, y1: clamp(Math.max(input.frame.y0, input.frame.y1), 0, 1) * pageH,
  }
  const fw = box.x1 - box.x0, fh = box.y1 - box.y0
  const maxCells = Math.max(10_000, o.maxCells ?? 8_000_000)
  // The cell is the finest that keeps the turned grid under maxCells. Until
  // the direction is known, assume the worst turn (45 degrees).
  const cellFor = (deg: number): number => {
    const a = (deg * Math.PI) / 180, ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a))
    return Math.max(o.cellPoints ?? 0, 0.75, Math.sqrt(((fw * ca + fh * sa) * (fw * sa + fh * ca)) / maxCells))
  }
  let c = cellFor(45)
  const nSeg = Math.floor(input.segments.length / 4)
  const diag: FieldTraceDiagnostics = {
    source: 'linework', angleDeg: null, patternSegments: 0, segments: nSeg,
    strokeGapPoints: 0, bridgePoints: 0, cellPoints: c, gridWidth: 0, gridHeight: 0, ms: 0,
  }
  const fail = (reason: 'no-pattern' | 'seed-not-in-pattern' | 'seed-outside-frame' | 'empty-frame', message: string): FieldTraceResult => {
    diag.ms = now() - t0
    return { ok: false, reason, message, diagnostics: diag }
  }
  if (!(fw > 0 && fh > 0)) return fail('empty-frame', 'the box to search has no area')
  const sx = input.seed.x * pageW, sy = input.seed.y * pageH
  if (!(sx >= box.x0 && sx <= box.x1 && sy >= box.y0 && sy <= box.y1)) return fail('seed-outside-frame', 'the point is outside the box searched')

  const segs = new Float64Array(nSeg * 4)
  for (let i = 0; i < nSeg * 4; i += 4) {
    segs[i] = input.segments[i]! * pageW
    segs[i + 1] = input.segments[i + 1]! * pageH
    segs[i + 2] = input.segments[i + 2]! * pageW
    segs[i + 3] = input.segments[i + 3]! * pageH
  }
  const tol = o.angleToleranceDeg ?? 2
  const inFamily = (i: number, a0: number): boolean => {
    const ax = segs[i * 4]!, ay = segs[i * 4 + 1]!, bx = segs[i * 4 + 2]!, by = segs[i * 4 + 3]!
    if (Math.hypot(bx - ax, by - ay) < 0.2) return false
    return angleGap((Math.atan2(by - ay, bx - ax) * 180) / Math.PI, a0) <= tol
  }
  /** Draw a direction's strokes that reach `within` into the grid; returns how many. */
  const drawFamily = (g: PatternGrid, a0: number, within: { x0: number; y0: number; x1: number; y1: number }, without?: Set<number>): { mask: Uint8Array; count: number } => {
    const mask = new Uint8Array(g.w * g.h)
    let count = 0
    for (let i = 0; i < nSeg; i++) {
      const ax = segs[i * 4]!, ay = segs[i * 4 + 1]!, bx = segs[i * 4 + 2]!, by = segs[i * 4 + 3]!
      if (Math.max(ax, bx) < within.x0 || Math.min(ax, bx) > within.x1 || Math.max(ay, by) < within.y0 || Math.min(ay, by) > within.y1) continue
      if (!inFamily(i, a0) || without?.has(i)) continue
      if (drawSegment(mask, g.w, g.h, gridX(g, ax, ay), gridY(g, ax, ay), gridX(g, bx, by), gridY(g, bx, by))) count++
    }
    return { mask, count }
  }

  // ---- 1. the pattern direction, and how far apart its strokes are at the
  // seed. Of the strongest directions there, the one whose strokes close
  // into a solid pattern with the smallest gap wins: a slat ceiling has a
  // second direction (panel joints, omega bars) as strong but far sparser.
  const half = Math.max(28, 24 * c)
  const win = { x0: Math.max(box.x0, sx - half), y0: Math.max(box.y0, sy - half), x1: Math.min(box.x1, sx + half), y1: Math.min(box.y1, sy + half) }
  /** Per close radius: the share of the window made solid, and whether the point itself is. */
  const seedCovered = new Map<number, boolean[]>()
  /** Per close radius: the share made solid of the 20 points just around the point. */
  const seedLocal = new Map<number, number[]>()
  const near = { x0: Math.max(box.x0, sx - 10), y0: Math.max(box.y0, sy - 10), x1: Math.min(box.x1, sx + 10), y1: Math.min(box.y1, sy + 10) }
  const fillCurve = (a0: number): number[] => {
    const g = patternGrid(a0, win, c)
    const { mask, count } = drawFamily(g, a0, win)
    if (count === 0) return []
    const inside = boxCells(g, win)
    let cells = 0
    for (let i = 0; i < inside.length; i++) cells += inside[i]!
    const close = boxCells(g, near)
    let closeCells = 0
    for (let i = 0; i < close.length; i++) closeCells += close[i]!
    const local: number[] = []
    const out: number[] = []
    const covered: boolean[] = []
    const gx = Math.floor(gridX(g, sx, sy)), gy = Math.floor(gridY(g, sx, sy))
    for (let r = 1; r <= Math.max(2, Math.ceil(12 / c)); r++) {
      const closed = closeXY(mask, g.w, g.h, 2 * r, r)
      let s = 0, sNear = 0
      for (let i = 0; i < closed.length; i++) { s += closed[i]! & inside[i]!; sNear += closed[i]! & close[i]! }
      out.push(cells > 0 ? s / cells : 0)
      local.push(closeCells > 0 ? sNear / closeCells : 0)
      // The point and the cells just around it: a tag or a symbol at the point is not a miss.
      let hit = false
      for (let dy = -r; dy <= r && !hit; dy++) {
        for (let dx = -r; dx <= r && !hit; dx++) {
          const x = gx + dx, y = gy + dy
          if (x >= 0 && y >= 0 && x < g.w && y < g.h && closed[y * g.w + x]) hit = true
        }
      }
      covered.push(hit)
    }
    seedCovered.set(a0, covered)
    seedLocal.set(a0, local)
    return out
  }
  const gapOf = (fills: number[], a0: number | null): number => {
    const top = fills.length > 0 ? Math.max(...fills) : 0
    if (top < 0.3) return Infinity
    const whole = 1 + fills.findIndex((f) => f >= 0.9 * top)
    /*
     * A field smaller than the window (#276: hatched islands 3 ft across):
     * the window only fills once the close reaches over the blank between
     * one field and the next, which is not the stroke gap. Where the pattern
     * is already solid around the point at a small close that leaves much of
     * the window empty, and what it makes solid stands on its own, that
     * close is the gap.
     */
    const small = a0 === null ? -1 : (seedLocal.get(a0) ?? []).findIndex((f) => f >= 0.9)
    if (small < 0 || small + 1 >= whole || 2 * (small + 1) * c > 7 || fills[small]! >= Math.min(0.65, 0.8 * top)) return whole
    return islandAt(a0!, small + 1) ? small + 1 : whole
  }
  /**
   * Whether the pattern closed by `r` is an island at the point: blank all
   * round within 40 points, and at least 24 points across both ways. One
   * cassette of a cassette ceiling or one panel of a slat ceiling is not: it
   * is narrower, or its strokes run on.
   */
  const islandAt = (a0: number, r: number): boolean => {
    const reach = { x0: sx - 40, y0: sy - 40, x1: sx + 40, y1: sy + 40 }
    const g = patternGrid(a0, reach, c)
    const { labels } = labelCells(closeXY(drawFamily(g, a0, reach).mask, g.w, g.h, 2 * r, r), g.w, g.h)
    const l = labels[Math.floor(gridY(g, sx, sy)) * g.w + Math.floor(gridX(g, sx, sy))]!
    if (l === 0) return false
    let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        if (labels[y * g.w + x] !== l) continue
        const p = gridPoint(g, x + 0.5, y + 0.5)
        if (Math.abs(p.x - sx) > 39 || Math.abs(p.y - sy) > 39) return false
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      }
    }
    return (x1 - x0 + 1) * c >= 24 && (y1 - y0 + 1) * c >= 24
  }
  let angle: number | null = null
  let fills: number[] = []
  const alternatives: Array<{ angleDeg: number; strokeGapPoints: number | null; coversPoint: boolean; chosen: boolean }> = []
  if (Number.isFinite(o.angleDeg)) {
    angle = ((o.angleDeg! % 180) + 180) % 180
    fills = fillCurve(angle)
  } else {
    /*
     * Of the strong directions near the point, the hatch is the one that is
     * solid AT the point (NOIC, 2026-11-26: on hatched fields the trace
     * latched onto other linework, a denser hatch beside the point winning on
     * the window as a whole). With `strokeSpacingPoints`, the direction whose
     * gap is nearest it wins. The others are reported, to retry with `angle`.
     */
    const want = o.strokeSpacingPoints !== undefined && o.strokeSpacingPoints > 0 ? o.strokeSpacingPoints : null
    for (let radius = Math.max(20, 30 * c); radius <= 640 && angle === null; radius *= 2) {
      const pa = patternAngles(segs, nSeg, sx, sy, radius, Math.max(3, 4 * c))
      if (pa.count < 24) continue
      let bestScore = Infinity
      alternatives.length = 0
      for (const cand of pa.angles) {
        if (cand.weight < 0.15 * pa.angles[0]!.weight) continue
        const f = fillCurve(cand.angle)
        const gap = gapOf(f, cand.angle)
        const covers = Number.isFinite(gap) && (seedCovered.get(cand.angle)?.[gap - 1] ?? false)
        alternatives.push({ angleDeg: Math.round(cand.angle * 100) / 100, strokeGapPoints: Number.isFinite(gap) ? Math.round(2 * gap * c * 100) / 100 : null, coversPoint: covers, chosen: false })
        if (!Number.isFinite(gap)) continue
        // Not solid at the point ranks after every one that is.
        const score = (covers ? 0 : 1e6) + (want !== null ? Math.abs(2 * gap * c - want) : gap)
        if (score < bestScore) { bestScore = score; angle = cand.angle; fills = f }
      }
      if (angle === null && pa.angles.length > 0) { angle = pa.angles[0]!.angle; fills = fillCurve(angle) }
    }
    for (const a of alternatives) a.chosen = angle !== null && Math.abs(a.angleDeg - Math.round(angle * 100) / 100) < 1e-6
  }
  if (alternatives.length > 1) diag.alternatives = alternatives
  diag.angleDeg = angle === null ? null : Math.round(angle * 100) / 100
  if (angle !== null && cellFor(angle) < c) {
    c = cellFor(angle)
    diag.cellPoints = c
    fills = fillCurve(angle)
  }

  // ---- 2. the pattern on a grid turned to it
  const g = patternGrid(angle ?? 0, box, c)
  const { w, h } = g
  diag.gridWidth = w
  diag.gridHeight = h
  const inBox = boxCells(g, box)
  const ink = o.image !== undefined && o.image.width > 0 && o.image.height > 0 ? inkOnGrid(o.image, g, box) : null
  const drawn = angle === null ? { mask: new Uint8Array(w * h), count: 0 } : drawFamily(g, angle, box)
  diag.patternSegments = drawn.count
  let base = drawn.mask
  let source: 'linework' | 'image' = 'linework'
  let rFill = gapOf(fills, angle)
  const sgx = Math.floor(gridX(g, sx, sy)), sgy = Math.floor(gridY(g, sx, sy))
  // Strokes too far apart to close without reaching over a border: a panel
  // grid is read from its cells instead (#287).
  let grid: PanelField | null = null
  if (angle !== null && o.bridgePoints === undefined && 2 * rFill * c >= MIN_PANEL_POINTS) {
    const every = new Uint8Array(w * h)
    const strokes: number[] = []
    for (let i = 0; i < nSeg; i++) {
      const ax = gridX(g, segs[i * 4]!, segs[i * 4 + 1]!), ay = gridY(g, segs[i * 4]!, segs[i * 4 + 1]!)
      const bx = gridX(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!), by = gridY(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!)
      if (drawSegment(every, w, h, ax, ay, bx, by) && (inFamily(i, angle) || inFamily(i, angle + 90))) strokes.push(ax, ay, bx, by)
    }
    // The box's own edge closes the panels it cuts.
    for (let i = 0; i < every.length; i++) if (!inBox[i]) every[i] = 1
    grid = panelField(every, g, sgx, sgy, strokes)
    if (grid !== null) {
      diag.panelGrid = { modulePoints: grid.module, panels: grid.panels }
      rFill = Math.ceil(Math.min(...grid.module) / (2 * c))
    }
  }
  if (!Number.isFinite(rFill)) {
    if (ink === null) {
      return fail('no-pattern', angle === null
        ? 'there are no strokes around that point'
        : `the strokes at that point (${Math.round(angle)} degrees) are too far apart to be a hatch; give bridgePoints, or use trace_area for a room`)
    }
    // No usable strokes: read the field off the rendered sheet instead.
    source = 'image'
    const blur = boxMean(ink, w, h, Math.max(2, Math.ceil(3 / c)))
    const around: number[] = []
    const rw = Math.ceil(half / c)
    for (let y = Math.max(0, sgy - rw); y < Math.min(h, sgy + rw); y++) {
      for (let x = Math.max(0, sgx - rw); x < Math.min(w, sgx + rw); x++) if (inBox[y * w + x]) around.push(blur[y * w + x]!)
    }
    const at = median(around)
    if (!(at > 0.04)) return fail('no-pattern', 'there is no pattern or tone at that point, on the linework or on the rendered sheet')
    base = new Uint8Array(w * h)
    for (let i = 0; i < base.length; i++) base[i] = blur[i]! >= 0.5 * at && blur[i]! <= 2 * at ? 1 : 0
    rFill = 1
  }
  diag.source = source
  diag.strokeGapPoints = Math.round(2 * rFill * c * 100) / 100
  // Across the strokes, close only the gap between neighbours. Along them,
  // further: a dashed stroke breaks at every grid line, column line and panel
  // joint, and its next dash is on the same line.
  const ry = o.bridgePoints !== undefined && o.bridgePoints > 0 ? Math.max(1, Math.ceil(o.bridgePoints / (2 * c))) : rFill
  const rx = Math.max(2 * ry, Math.ceil(4 / c))
  // The open drops anything narrower than `minWidthPoints`: a single stroke,
  // a hatched wall, a neck joining two fields through a wall's poche.
  const rOpen = Math.max(ry, Math.round((o.minWidthPoints ?? 10) / (2 * c)))
  diag.bridgePoints = Math.round(2 * ry * c * 100) / 100

  // Grid lines drawn along the pattern are not its strokes (#229).
  const gridLines = grid === null && angle !== null && source === 'linework'
    ? gridLineStrokes(segs, nSeg, angle, 2 * rFill * c, inFamily, box) : new Set<number>()
  const inPattern = (i: number, a0: number): boolean => !gridLines.has(i) && inFamily(i, a0)
  if (gridLines.size > 0) base = drawFamily(g, angle!, box, gridLines).mask

  // ---- 3. solid fields
  const solid = grid !== null ? grid.solid : openXY(closeXY(base, w, h, rx, ry), w, h, rOpen, rOpen)
  for (let i = 0; i < solid.length; i++) solid[i] = solid[i]! & inBox[i]!
  // Edge at the hatch (Coinbase blind test #11): only strokes on the hatch's
  // own spacing hold the field up; a band of wall lines past them goes.
  if (grid === null && o.edge === 'hatch' && angle !== null && source === 'linework') {
    const lat = hatchMembers(segs, nSeg, angle, inPattern, box, sx, sy, o.strokeSpacingPoints)
    if (lat !== null) {
      const mask = new Uint8Array(w * h)
      for (const i of lat.members) {
        drawSegment(mask, w, h, gridX(g, segs[i * 4]!, segs[i * 4 + 1]!), gridY(g, segs[i * 4]!, segs[i * 4 + 1]!), gridX(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!), gridY(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!))
      }
      const held = closeXY(mask, w, h, rx, Math.max(1, Math.ceil(lat.period / (2 * c)) + 1))
      // Each member covers half a spacing either side of it (7 1/2" OC is
      // 7 1/2" a member), so the edge goes half a spacing past the last one,
      // stopping at the first drawn line on the way (the hatch's edge line).
      const ink = new Uint8Array(w * h)
      for (let i = 0; i < nSeg; i++) {
        drawSegment(ink, w, h, gridX(g, segs[i * 4]!, segs[i * 4 + 1]!), gridY(g, segs[i * 4]!, segs[i * 4 + 1]!), gridX(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!), gridY(g, segs[i * 4 + 2]!, segs[i * 4 + 3]!))
      }
      let grown = held
      for (let step = 0; step < Math.round(lat.period / (2 * c)); step++) {
        const next = grown.slice()
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x
            if (grown[i] || ink[i]) continue
            if ((y > 0 && grown[i - w]) || (y < h - 1 && grown[i + w])) next[i] = 1
          }
        }
        grown = next
      }
      for (let i = 0; i < solid.length; i++) solid[i] = solid[i]! & grown[i]!
      diag.hatch = { periodPoints: Math.round(lat.period * 1000) / 1000, members: lat.members.length, strokes: lat.strokes }
    }
  }
  const { labels, sizes } = labelCells(solid, w, h)

  let seedLabel = sgx >= 0 && sgy >= 0 && sgx < w && sgy < h ? labels[sgy * w + sgx]! : 0
  if (seedLabel === 0) {
    // The point is on a column or a tag inside the field: take the nearest field cell.
    const reach = 3 * Math.max(rx, rOpen) + 3
    let bestD = Infinity
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const x = sgx + dx, y = sgy + dy
        if (x < 0 || y < 0 || x >= w || y >= h) continue
        const l = labels[y * w + x]!
        const d = dx * dx + dy * dy
        if (l !== 0 && d < bestD) { bestD = d; seedLabel = l }
      }
    }
  }
  if (seedLabel === 0) {
    return fail('seed-not-in-pattern', 'the point is not inside a hatched field (the nearest pattern is too thin or too far)')
  }

  // Pattern density per field (raw stroke cells per cell), to keep `all` to the same pattern.
  const rawCount = new Float64Array(sizes.length)
  const bbox = new Int32Array(sizes.length * 4)
  // The middle of each field's longest row of cells: a point well inside it.
  const bestRun = new Int32Array(sizes.length * 3)
  for (let l = 1; l < sizes.length; l++) { bbox[l * 4] = w; bbox[l * 4 + 1] = h; bbox[l * 4 + 2] = -1; bbox[l * 4 + 3] = -1 }
  for (let y = 0; y < h; y++) {
    let runL = 0, runStart = 0
    for (let x = 0; x <= w; x++) {
      const l = x < w ? labels[y * w + x]! : 0
      if (x === w || l !== runL) {
        if (runL !== 0 && x - runStart > bestRun[runL * 3]!) { bestRun[runL * 3] = x - runStart; bestRun[runL * 3 + 1] = (runStart + x) >> 1; bestRun[runL * 3 + 2] = y }
        runL = l; runStart = x
      }
      if (x === w) break
      if (l === 0) continue
      rawCount[l] = rawCount[l]! + base[y * w + x]!
      if (x < bbox[l * 4]!) bbox[l * 4] = x
      if (y < bbox[l * 4 + 1]!) bbox[l * 4 + 1] = y
      if (x > bbox[l * 4 + 2]!) bbox[l * 4 + 2] = x
      if (y > bbox[l * 4 + 3]!) bbox[l * 4 + 3] = y
    }
  }
  const density = (l: number) => rawCount[l]! / sizes[l]!
  const seedDensity = density(seedLabel)
  const chosen = [seedLabel]
  if (o.all === true) {
    const minCells = (o.minFieldPoints2 ?? 0.01 * sizes[seedLabel]! * c * c) / (c * c)
    for (let l = 1; l < sizes.length; l++) {
      if (l === seedLabel || sizes[l]! < minCells) continue
      const d = density(l)
      if (!(d >= 0.5 * seedDensity && d <= 2 * seedDensity)) continue
      // Another field must be at least twice `minWidthPoints` across somewhere:
      // a wall drawn with the same hatch is a long strip, not a ceiling.
      const bx0 = bbox[l * 4]! - 1, by0 = bbox[l * 4 + 1]! - 1, bw = bbox[l * 4 + 2]! - bx0 + 2, bh = bbox[l * 4 + 3]! - by0 + 2
      const sub = new Uint8Array(bw * bh)
      for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) sub[y * bw + x] = labels[(by0 + y) * w + bx0 + x] === l ? 1 : 0
      if (holdsCircle(sub, bw, bh, 2 * rOpen)) chosen.push(l)
    }
  }

  const minCutoutCells = (o.minCutoutPoints2 ?? 100) / (c * c)
  const eps = o.simplifyPoints ?? (grid !== null ? 2 * c : c)
  const inkBlur = ink === null ? null : boxMean(ink, w, h, Math.max(1, ry + 1))
  const isChosen = new Uint8Array(sizes.length)
  for (const l of chosen) isChosen[l] = 1
  // A turned cell can poke a fraction of a cell past the box; the outline stays inside it.
  const norm = (p: Point): Point => ({ x: clamp(p.x, box.x0, box.x1) / pageW, y: clamp(p.y, box.y0, box.y1) / pageH })

  // Lines an edge may be fitted to: every drawn segment not of the pattern.
  let fitted = 0
  const fitTol = grid !== null ? 2 * c : Math.max(2 * c, 1.5 * (diag.hatch?.periodPoints ?? diag.strokeGapPoints))
  // The open's square cuts a corner that points along the strokes back by its own width.
  const cornerReach = grid !== null ? 2 * c : (2 * rOpen + 1) * c + diag.strokeGapPoints
  let edgeLines: Float64Array | null = null
  if (o.fitEdges === true) {
    const keep: number[] = []
    const crossing = angle !== null && source === 'linework'
      ? crossHatchStrokes(segs, nSeg, angle, diag.hatch?.periodPoints ?? diag.strokeGapPoints, inFamily, box, sx, sy)
      : new Set<number>()
    for (let i = 0; i < nSeg; i++) {
      const ax = segs[i * 4]!, ay = segs[i * 4 + 1]!, bx = segs[i * 4 + 2]!, by = segs[i * 4 + 3]!
      if (Math.hypot(bx - ax, by - ay) < 1) continue
      if ((angle !== null && inFamily(i, angle)) || crossing.has(i)) continue
      if (Math.max(ax, bx) < box.x0 || Math.min(ax, bx) > box.x1 || Math.max(ay, by) < box.y0 || Math.min(ay, by) > box.y1) continue
      keep.push(ax, ay, bx, by)
    }
    edgeLines = Float64Array.from(keep)
  }

  const fields: TracedField[] = []
  for (const l of chosen) {
    const bx0 = bbox[l * 4]!, by0 = bbox[l * 4 + 1]!, bx1 = bbox[l * 4 + 2]!, by1 = bbox[l * 4 + 3]!
    // Local grid with a one-cell empty border, so every hole is enclosed.
    const lw = bx1 - bx0 + 3, lh = by1 - by0 + 3
    const local = new Uint8Array(lw * lh)
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) if (labels[y * w + x] === l) local[(y - by0 + 1) * lw + (x - bx0 + 1)] = 1
    }
    const toPoint = (lx: number, ly: number): Point => gridPoint(g, bx0 - 1 + lx, by0 - 1 + ly)
    const globalAt = (lx: number, ly: number) => (by0 - 1 + ly) * w + bx0 - 1 + lx

    // A blank patch on the rendered sheet inside the field: strokes painted
    // over by a white masking region, so not this pattern on the sheet.
    const hiddenCut: FieldCutout[] = []
    let blankCells = 0, insideInkSum = 0, fieldCells = 0, insideMedian = 0
    if (inkBlur !== null && ink !== null) {
      const sample: number[] = []
      for (let y = 1; y < lh - 1; y += 2) for (let x = 1; x < lw - 1; x += 2) if (local[y * lw + x]) sample.push(inkBlur[globalAt(x, y)]!)
      insideMedian = median(sample)
      const blank = new Uint8Array(lw * lh)
      for (let y = 1; y < lh - 1; y++) {
        for (let x = 1; x < lw - 1; x++) {
          if (!local[y * lw + x]) continue
          const at = globalAt(x, y)
          fieldCells++
          insideInkSum += ink[at]!
          if (inkBlur[at]! < 0.1 * insideMedian) { blank[y * lw + x] = 1; blankCells++ }
        }
      }
      if (insideMedian > 0 && blankCells > 0) {
        const bl = labelCells(openXY(blank, lw, lh, rOpen, rOpen), lw, lh)
        for (let k = 1; k < bl.sizes.length; k++) {
          if (bl.sizes[k]! < minCutoutCells) continue
          let cx = 0, cy = 0
          for (let i = 0; i < bl.labels.length; i++) {
            if (bl.labels[i] !== k) continue
            local[i] = 0
            cx += i % lw; cy += Math.floor(i / lw)
          }
          hiddenCut.push({ areaPoints2: bl.sizes[k]! * c * c, center: norm(toPoint(cx / bl.sizes[k]! + 0.5, cy / bl.sizes[k]! + 0.5)), hidden: true })
        }
      }
    }

    // Holes: empty cells the border flood cannot reach.
    const outside = new Uint8Array(lw * lh)
    for (let i = 0; i < local.length; i++) outside[i] = local[i] ? 0 : 1
    const hl = labelCells(outside, lw, lh)
    const borderLabel = hl.labels[0]!
    const holeSum = new Float64Array(hl.sizes.length * 2)
    for (let i = 0; i < hl.labels.length; i++) {
      const k = hl.labels[i]!
      if (k === 0 || k === borderLabel) continue
      holeSum[k * 2] = holeSum[k * 2]! + i % lw
      holeSum[k * 2 + 1] = holeSum[k * 2 + 1]! + Math.floor(i / lw)
    }
    const cutouts: FieldCutout[] = []
    let filled = 0
    const fillHole = new Uint8Array(hl.sizes.length)
    for (let k = 1; k < hl.sizes.length; k++) {
      if (k === borderLabel) continue
      if (hl.sizes[k]! < minCutoutCells) { fillHole[k] = 1; filled++; continue }
      const ctr = norm(toPoint(holeSum[k * 2]! / hl.sizes[k]! + 0.5, holeSum[k * 2 + 1]! / hl.sizes[k]! + 0.5))
      const near = (hc: FieldCutout) => Math.abs(hc.center.x - ctr.x) * pageW < 3 * c && Math.abs(hc.center.y - ctr.y) * pageH < 3 * c
      if (!hiddenCut.some(near)) cutouts.push({ areaPoints2: hl.sizes[k]! * c * c, center: ctr })
    }
    for (let i = 0; i < hl.labels.length; i++) if (fillHole[hl.labels[i]!]) local[i] = 1

    const rings: Polygon[] = []
    for (const ring of boundaryRings(local, lw, lh, 10_000)) {
      let simple = simplifyRing(ring.map(([lx, ly]) => toPoint(lx, ly)), eps, 20_000)
      if (o.fitEdges === true && edgeLines !== null) {
        const fit = fitRingToLines(simple, edgeLines, fitTol, cornerReach)
        if (fit.moved > 0) { simple = simplifyRing(fit.ring, Math.max(0.25, c / 2), 20_000); fitted += fit.moved }
      }
      if (simple.length >= 3) rings.push(simple)
    }
    if (rings.length === 0) continue
    // Outer outlines first (largest first), then the holes. Turning the grid keeps winding.
    const signed = (r: Polygon) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!; s += a.x * b.y - b.x * a.y } return s / 2 }
    const outers = rings.filter((r) => signed(r) > 0).sort((a, b) => signed(b) - signed(a))
    const holes = rings.filter((r) => signed(r) <= 0)
    const ordered = [...outers, ...holes]
    const field: TracedField = {
      rings: ordered.map((r) => r.map(norm)), areaPoints2: regionArea(ordered), seed: l === seedLabel,
      inside: norm(gridPoint(g, bestRun[l * 3 + 1]! + 0.5, bestRun[l * 3 + 2]! + 0.5)),
      cutouts: [...cutouts, ...hiddenCut].sort((a, b) => b.areaPoints2 - a.areaPoints2), filledHoles: filled,
    }
    if (inkBlur !== null && fieldCells > 0) {
      // A band just past the edge: does the sheet show the same texture there?
      const pad = Math.max(2, 2 * rOpen)
      const ex0 = Math.max(0, bx0 - pad), ey0 = Math.max(0, by0 - pad)
      const ex1 = Math.min(w - 1, bx1 + pad), ey1 = Math.min(h - 1, by1 + pad)
      const ew = ex1 - ex0 + 1, eh = ey1 - ey0 + 1
      const mine = new Uint8Array(ew * eh)
      for (let y = ey0; y <= ey1; y++) for (let x = ex0; x <= ex1; x++) if (labels[y * w + x] === l) mine[(y - ey0) * ew + x - ex0] = 1
      const grown = dilateXY(mine, ew, eh, pad, pad)
      let band = 0, alike = 0
      for (let i = 0; i < grown.length; i++) {
        if (!grown[i] || mine[i]) continue
        const at = (ey0 + Math.floor(i / ew)) * w + ex0 + (i % ew)
        if (!inBox[at] || isChosen[labels[at]!]) continue
        band++
        if (inkBlur[at]! >= 0.6 * insideMedian && inkBlur[at]! <= 1.6 * insideMedian) alike++
      }
      field.visual = {
        insideInk: Math.round((insideInkSum / fieldCells) * 1000) / 1000,
        edgeContinues: band > 0 ? Math.round((alike / band) * 1000) / 1000 : 0,
        blankInside: Math.round((blankCells / fieldCells) * 1000) / 1000,
      }
    }
    fields.push(field)
  }
  if (o.fitEdges === true) diag.fittedCorners = fitted
  if (fields.length === 0) return fail('seed-not-in-pattern', 'the field at that point has no outline')
  fields.sort((a, b) => (a.seed === b.seed ? b.areaPoints2 - a.areaPoints2 : a.seed ? -1 : 1))
  diag.ms = now() - t0
  return { ok: true, fields, diagnostics: diag }
}
