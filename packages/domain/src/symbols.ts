/**
 * Symbols drawn over a ceiling are not its edge.
 *
 * Ported from the submittal pipeline's PDF gate (maxxit-submittals
 * pipeline/pdfgate/gate.py _no_leaves, _fills, _grid_dirs; _shut_leaves is
 * why). The room tracer floods the space between strokes, so anything drawn
 * inside a room cuts into its outline:
 *
 * - Door leaves drawn open: a short stroke that meets a wall at a slant to
 *   every wall it touches (Metcon A-121's doors open at 45 degrees cut
 *   parallelograms out of the ceiling). A leaf square to its wall is kept: it
 *   looks the same as a wall stub. Unlike the pipeline, a leaf must be hinged
 *   at one end only, so a short chamfer wall between two walls stays.
 * - Small hatched symbols: five or more short parallel strokes side by side,
 *   closer than 0.4 ft, together no bigger than 6 ft (Metcon's hatched shapes
 *   at the doors). Matches the pipeline's _fills.
 * - Strokes off the tile grid's two directions in the grid's own pen: a
 *   projector's sight lines or a diffuser's X across the tiles (Metcon
 *   training room 134). Chords of a drawn arc are kept.
 * - Centre lines that run right through: a building grid line through a column
 *   wrap or a room cut the outline in half (#157). Not in the pipeline.
 *
 * The pipeline puts a leaf back only when it stands inside the room; leaving
 * the stroke out of the trace does the same, and a leaf swinging into the next
 * room changes nothing here (the doorway is bridged either way).
 *
 * Units: PDF points; fpp is feet per point.
 */
import { drawnArcs } from './drawnArcs.js'
import type { Point } from './geometry.js'

export interface Stroke { x1: number; y1: number; x2: number; y2: number }

/** Feet: a door leaf is at most this long. */
export const LEAF_FT = 4
/** Feet: strokes closer than this, side by side, are one hatched fill. */
export const FILL_GAP_FT = 0.4
/** Feet: a hatched symbol over a ceiling is smaller than this. */
export const FILL_MAX_FT = 6
/** Degrees: a stroke this near the grid's two directions is a tile joint. */
export const GRID_DEG = 2

const len = (s: Stroke) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
const angle180 = (s: Stroke) => ((((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI) % 180) + 180) % 180

function pointToSeg(px: number, py: number, s: Stroke): number {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L2 = dx * dx + dy * dy
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / L2))
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy))
}

function segsCross(a: Stroke, b: Stroke): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  return o(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) * o(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) < 0
    && o(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) * o(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) < 0
}

/** Shortest distance between two strokes (shapely's LineString.distance). */
export function strokeDistance(a: Stroke, b: Stroke): number {
  if (segsCross(a, b)) return 0
  return Math.min(pointToSeg(a.x1, a.y1, b), pointToSeg(a.x2, a.y2, b), pointToSeg(b.x1, b.y1, a), pointToSeg(b.x2, b.y2, a))
}

/** Strokes in buckets, for "which strokes are near this one". */
class Buckets {
  private cells = new Map<string, number[]>()
  constructor(private segs: readonly Stroke[], private size: number) {
    segs.forEach((s, i) => this.each(s, 0, (k) => { const l = this.cells.get(k); if (l) l.push(i); else this.cells.set(k, [i]) }))
  }
  private each(s: Stroke, pad: number, f: (k: string) => void) {
    const x0 = Math.floor((Math.min(s.x1, s.x2) - pad) / this.size), x1 = Math.floor((Math.max(s.x1, s.x2) + pad) / this.size)
    const y0 = Math.floor((Math.min(s.y1, s.y2) - pad) / this.size), y1 = Math.floor((Math.max(s.y1, s.y2) + pad) / this.size)
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) f(`${x},${y}`)
  }
  near(s: Stroke, pad: number): number[] {
    const out = new Set<number>()
    this.each(s, pad, (k) => { for (const i of this.cells.get(k) ?? []) out.add(i) })
    return [...out]
  }
}

/** Door leaves drawn open: indices of short strokes that meet a wall at a slant to every long stroke they touch. */
export function doorLeaves(segs: readonly Stroke[], fpp: number): number[] {
  const leaf = LEAF_FT / fpp, touch = 0.5 / fpp, B = new Buckets(segs, Math.max(leaf, 1))
  const out: number[] = []
  segs.forEach((s, k) => {
    const L = len(s)
    if (L > leaf || L * fpp < 1) return                               // longer is a wall; under a foot is a jamb or a tick
    const a = angle180(s)
    const near = B.near(s, touch).filter((j) => j !== k && len(segs[j]!) > leaf && strokeDistance(s, segs[j]!) <= touch)
    // Hinged at one end only: a short stroke between two walls at both ends is a chamfered corner, not a leaf.
    const ends = [[s.x1, s.y1], [s.x2, s.y2]].filter(([x, y]) => near.some((j) => pointToSeg(x!, y!, segs[j]!) <= touch)).length
    if (ends !== 1) return
    if (near.length && near.every((j) => { const d = Math.abs(a - angle180(segs[j]!)); return Math.min(d % 90, 90 - (d % 90)) > 5 })) out.push(k)
  })
  return out
}

/** Small hatched symbols: the strokes of each fill and its convex hull. */
export function hatchedFills(segs: readonly Stroke[], fpp: number): Array<{ strokes: number[]; hull: Point[] }> {
  const fam = new Map<number, number[]>()
  segs.forEach((s, i) => {
    const L = len(s)
    if (L <= 0 || L * fpp > FILL_MAX_FT) return
    const k = Math.round(angle180(s) / 3) % 60
    const l = fam.get(k); if (l) l.push(i); else fam.set(k, [i])
  })
  const out: Array<{ strokes: number[]; hull: Point[] }> = []
  const gap = FILL_GAP_FT / fpp
  for (const idx of fam.values()) {
    if (idx.length < 5) continue
    const ss = idx.map((i) => segs[i]!), B = new Buckets(ss, Math.max(gap * 4, FILL_MAX_FT / fpp / 4))
    const up = ss.map((_, i) => i)
    const root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]! } return i }
    ss.forEach((g, i) => { for (const j of B.near(g, gap)) if (j !== i && strokeDistance(g, ss[j]!) * fpp <= FILL_GAP_FT) up[root(i)] = root(j) })
    const comp = new Map<number, number[]>()
    ss.forEach((_, i) => { const r = root(i); const l = comp.get(r); if (l) l.push(i); else comp.set(r, [i]) })
    for (const run of comp.values()) {
      if (run.length < 5) continue
      const hull = convexHull(run.flatMap((i) => [{ x: ss[i]!.x1, y: ss[i]!.y1 }, { x: ss[i]!.x2, y: ss[i]!.y2 }]))
      if (hull.length < 3) continue
      const xs = hull.map((p) => p.x), ys = hull.map((p) => p.y)
      if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * fpp <= FILL_MAX_FT) out.push({ strokes: run.map((i) => idx[i]!), hull })
    }
  }
  return out
}

function convexHull(pts: Point[]): Point[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  if (p.length < 3) return p
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lo: Point[] = [], hi: Point[] = []
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q) }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q) }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)]
}

/** Indices of strokes off the grid's two directions (the most drawn direction and square to it). */
export function offGrid(segs: readonly Stroke[]): number[] {
  const ang = (s: Stroke) => ((((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI) % 90) + 90) % 90
  const w = new Map<number, number>()
  for (const s of segs) { const k = Math.round(ang(s)); w.set(k, (w.get(k) ?? 0) + len(s)) }
  if (w.size === 0) return []
  const d = [...w].reduce((a, b) => (b[1] > a[1] ? b : a))[0] % 90
  const out: number[] = []
  segs.forEach((s, i) => { const x = Math.abs(ang(s) - d); if (Math.min(x, 90 - x) > GRID_DEG) out.push(i) })
  return out
}

/** Points: the longest dash of a centre line drawn as separate pieces. */
const DASH_MAX_PT = 100
/** Points: how far a dash may sit off the line it belongs to (a filled dash is as wide as its pen). */
const DASH_OFF_PT = 1.2

/**
 * Centre lines drawn as separate dashes: long, short, long, short on one line
 * with even gaps, at least three of each. Exporters that explode line types
 * leave no dash pattern on the pen, only the pieces.
 */
export function chainsOfPieces(segs: readonly Stroke[]): Array<{ line: Stroke; strokes: number[] }> {
  const idx = segs.map((_, i) => i).filter((i) => { const L = len(segs[i]!); return L >= 1 && L <= DASH_MAX_PT })
  const ss = idx.map((i) => segs[i]!), B = new Buckets(ss, 12)
  const used = new Uint8Array(ss.length)
  const out: Array<{ line: Stroke; strokes: number[] }> = []
  ss.forEach((a, k) => {
    const L = len(a)
    if (used[k] || L < 6) return                                      // start on a long dash: a short one is too short to aim by
    const ux = (a.x2 - a.x1) / L, uy = (a.y2 - a.y1) / L
    const at = (x: number, y: number) => ({ s: (x - a.x1) * ux + (y - a.y1) * uy, off: Math.abs((x - a.x1) * uy - (y - a.y1) * ux) })
    const span = (j: number): [number, number] | null => {
      const p = at(ss[j]!.x1, ss[j]!.y1), q = at(ss[j]!.x2, ss[j]!.y2)
      return p.off > DASH_OFF_PT || q.off > DASH_OFF_PT || Math.abs(p.s - q.s) < 1 ? null : [Math.min(p.s, q.s), Math.max(p.s, q.s)]
    }
    const reach = L * 0.75                                            // a gap is well under the long dash
    // The dashes from this one on, one way (dir 1) or the other (dir -1), each with the strokes that draw it.
    const walk = (dir: 1 | -1) => {
      const dashes: Array<{ from: number; to: number; strokes: number[] }> = []
      let edge = dir === 1 ? L : 0
      for (;;) {
        const q = edge + dir * reach
        const next = B.near({ x1: a.x1 + edge * ux, y1: a.y1 + edge * uy, x2: a.x1 + q * ux, y2: a.y1 + q * uy }, DASH_OFF_PT)
          .flatMap((j) => { const sp = span(j); return sp === null ? [] : [{ j, near: dir === 1 ? sp[0] : -sp[1], far: dir === 1 ? sp[1] : -sp[0] }] })
          .filter((n) => n.near > dir * edge + 0.3 && n.near <= dir * edge + reach)
          .sort((m, n) => m.near - n.near)
        const first = next[0]
        if (first === undefined) return dashes
        const same = next.filter((n) => n.near - first.near < 0.3)    // a filled dash has two long sides
        const far = Math.max(...same.map((n) => n.far))
        dashes.push(dir === 1 ? { from: first.near, to: far, strokes: same.map((n) => n.j) } : { from: -far, to: -first.near, strokes: same.map((n) => n.j) })
        edge = dir * far
      }
    }
    const own = B.near(a, DASH_OFF_PT).filter((j) => { const sp = span(j); return sp !== null && Math.abs(sp[0]) < 0.3 && Math.abs(sp[1] - L) < 0.3 })
    const all = [...walk(-1).reverse(), { from: 0, to: L, strokes: own }, ...walk(1)]
    // The first and last dash may be cut short where the line ends.
    const inner = all.slice(1, -1)
    if (inner.length < 5) return
    const size = inner.map((d) => d.to - d.from), gaps = all.slice(1).map((d, i) => d.from - all[i]!.to)
    const even = size.filter((_, i) => i % 2 === 0), odd = size.filter((_, i) => i % 2 === 1)
    const alike = (xs: number[]) => Math.max(...xs) - Math.min(...xs) <= Math.max(0.6, 0.15 * Math.max(...xs))
    if (!alike(even) || !alike(odd) || !alike(gaps)) return
    const big = Math.max(even[0]!, odd[0]!), small = Math.min(even[0]!, odd[0]!)
    if (big < 2.5 * small) return                                     // plain dashes: a hidden or overhead edge
    const s0 = all[0]!.from, s1 = all.at(-1)!.to
    for (const d of all) for (const j of d.strokes) used[j] = 1
    out.push({
      line: { x1: a.x1 + s0 * ux, y1: a.y1 + s0 * uy, x2: a.x1 + s1 * ux, y2: a.y1 + s1 * uy },
      strokes: all.flatMap((d) => d.strokes.map((j) => idx[j]!)),
    })
  })
  return out
}

/**
 * Centre lines that run right through what they cross: in past one drawn line
 * and out past another. That is a building grid line or an axis, never the
 * edge of a ceiling. One that stops at the walls is kept, since it may be
 * drawn as a limit, and so are plain dashes (a soffit's hidden edge).
 * `chain` says which strokes have a centre-line pen; ones drawn as separate
 * pieces are found by their rhythm.
 */
export function throughCentreLines(segs: readonly Stroke[], fpp: number, chain?: ArrayLike<number | boolean>): Array<{ strokes: number[] }> {
  const lines = chainsOfPieces(chain ? segs.map((s, i) => (chain[i] ? { ...s, x2: s.x1, y2: s.y1 } : s)) : segs)
  if (chain) segs.forEach((s, i) => { if (chain[i] && len(s) > 0) lines.push({ line: s, strokes: [i] }) })
  if (lines.length === 0) return []
  const ours = new Set(lines.flatMap((l) => l.strokes))
  const solid = segs.filter((s, i) => !ours.has(i) && len(s) * fpp >= 1)
  const past = 0.5 / fpp
  return lines.filter(({ line }) => {
    const L = len(line)
    if (L < 2 * past) return false
    const ux = (line.x2 - line.x1) / L, uy = (line.y2 - line.y1) / L
    let lo = Infinity, hi = -Infinity
    for (const s of solid) {
      if (!segsCross(line, s)) continue
      const o1 = (s.x1 - line.x1) * uy - (s.y1 - line.y1) * ux, o2 = (s.x2 - line.x1) * uy - (s.y2 - line.y1) * ux
      const t = o1 / (o1 - o2)
      const at = (s.x1 + t * (s.x2 - s.x1) - line.x1) * ux + (s.y1 + t * (s.y2 - s.y1) - line.y1) * uy
      if (at < past || at > L - past) continue
      if (at < lo) lo = at
      if (at > hi) hi = at
    }
    return hi - lo >= 1 / fpp                                         // two crossings a foot apart: more than one wall's two faces
  }).map(({ strokes }) => ({ strokes }))
}

export interface SymbolsLeftOut { keep: Uint8Array; leaves: number; fills: number; offGrid: number; gridLines: number }

/**
 * Which strokes a room trace should see: door leaves and hatched fills left
 * out, and (given the tile grid's pen) strokes in that pen across the grid,
 * except a drawn arc's chords, and centre lines that run right through.
 * `widths` is each stroke's width when known, `chain` which have a centre-line pen.
 */
export function withoutSymbols(segs: readonly Stroke[], fpp: number, opts: { widths?: ArrayLike<number>; gridPen?: number | null; chain?: ArrayLike<number | boolean> } = {}): SymbolsLeftOut {
  const keep = new Uint8Array(segs.length).fill(1)
  const leaves = doorLeaves(segs, fpp)
  for (const i of leaves) keep[i] = 0
  const fills = hatchedFills(segs, fpp)
  for (const f of fills) for (const i of f.strokes) keep[i] = 0
  const through = throughCentreLines(segs, fpp, opts.chain)
  for (const l of through) for (const i of l.strokes) keep[i] = 0
  let off = 0
  if (opts.widths && opts.gridPen != null) {
    const pen = segs.map((_, i) => i).filter((i) => Math.abs(opts.widths![i]! - opts.gridPen!) < 0.02)
    if (pen.length >= 8) {
      const sub = pen.map((i) => segs[i]!)
      const onArc = new Set<string>()
      for (const a of drawnArcs(sub.map((s) => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] as [Point, Point]), 6 / 12 / fpp))
        for (const p of a.pts) onArc.add(`${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      for (const k of offGrid(sub)) {
        const s = sub[k]!
        if (onArc.has(`${s.x1.toFixed(2)},${s.y1.toFixed(2)}`) && onArc.has(`${s.x2.toFixed(2)},${s.y2.toFixed(2)}`)) continue
        if (keep[pen[k]!]) { keep[pen[k]!] = 0; off++ }
      }
    }
  }
  return { keep, leaves: leaves.length, fills: fills.length, offGrid: off, gridLines: through.length }
}
