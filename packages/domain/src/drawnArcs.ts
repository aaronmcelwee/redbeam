/**
 * Curves follow the architect's arc.
 *
 * Ported from the submittal pipeline (maxxit-submittals pipeline/pdfplan.py
 * arcs, _arcs, _chains, _smooth_chains, _circle, snap_curve). A Revit PDF
 * writes a curved wall or bulkhead as many short chords; this finds the true
 * centre and radius again. A traced or clicked curve is then put on that arc:
 * the sides either side slide onto its tangents, so a straight wall runs into
 * the curve without a kink, and the arc is drawn between the tangent points.
 * Park Road's curve was clicked as straight facets; Coinbase's skylight clicks
 * sat 12 to 42 pt off the drawn arc.
 *
 * Units: PDF points.
 */
import type { Point } from './geometry.js'

export interface DrawnArc { cx: number; cy: number; r: number; a0: number; sweep: number; pts: Point[] }

const DRAWN_ARC_SWEEP = 15
const DRAWN_ARC_TURN = 25
const DRAWN_ARC_EVEN = 3
const DRAWN_ARC_FIT: [number, number] = [0.3, 0.01]
const ARC_STEP = 5
const SNAP_STEP_DEG = 60
/** Inches: a drawn curve tighter than this is a symbol (a bubble, a light), not a wall or a ceiling edge. */
export const DRAWN_ARC_MIN_R_IN = 6
/** Inches: an outline point this near an architect's arc was clicked on it. */
export const SNAP_TOL_IN = 6

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const deg = (r: number) => (r * 180) / Math.PI
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const mod = (a: number, m: number) => ((a % m) + m) % m

/** The least-squares circle through the points (algebraic fit): centre, radius and the worst miss. */
export function fitCircle(pts: readonly Point[]): { cx: number; cy: number; r: number; miss: number } | null {
  if (pts.length < 3) return null
  // Normal equations of [2x 2y 1][cx cy c]' = x²+y².
  let sxx = 0, sxy = 0, sx = 0, syy = 0, sy = 0, n = 0, bx = 0, by = 0, b1 = 0
  for (const p of pts) {
    const x = 2 * p.x, y = 2 * p.y, z = p.x * p.x + p.y * p.y
    sxx += x * x; sxy += x * y; sx += x; syy += y * y; sy += y; n += 1
    bx += x * z; by += y * z; b1 += z
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], b = [bx, by, b1]
  const det3 = (m: number[][]) => m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!)
  const D = det3(M)
  if (Math.abs(D) < 1e-12) return null
  const col = (k: number) => M.map((row, i) => row.map((v, j) => (j === k ? b[i]! : v)))
  const cx = det3(col(0)) / D, cy = det3(col(1)) / D, c = det3(col(2)) / D
  const r2 = c + cx * cx + cy * cy
  if (r2 <= 0) return null
  const r = Math.sqrt(r2)
  return { cx, cy, r, miss: Math.max(...pts.map((p) => Math.abs(Math.hypot(p.x - cx, p.y - cy) - r))) }
}

type Seg = [Point, Point]
const keyOf = (q: number) => (p: Point) => `${Math.round(p.x / q)},${Math.round(p.y / q)}`

function adjacency(segs: Seg[], key: (p: Point) => string): Map<string, number[]> {
  const adj = new Map<string, number[]>()
  segs.forEach(([a, b], i) => { for (const k of [key(a), key(b)]) { const l = adj.get(k); if (l) l.push(i); else adj.set(k, [i]) } })
  return adj
}

/** Segments joined end to end where exactly two meet (a plotter writes an arc as many short strokes). */
function chains(segs: Seg[], q = 0.05): Point[][] {
  const key = keyOf(q), adj = adjacency(segs, key), used = new Set<number>(), out: Point[][] = []
  segs.forEach(([a, b], i) => {
    if (used.has(i)) return
    used.add(i)
    const ch = [a, b]
    for (const end of [1, 0]) {
      for (;;) {
        const p = end ? ch[ch.length - 1]! : ch[0]!, k = key(p), all = adj.get(k) ?? [], nx = all.filter((j) => !used.has(j))
        if (all.length !== 2 || !nx.length) break
        const j = nx[0]!; used.add(j)
        const o = key(segs[j]![0]) === k ? segs[j]![1] : segs[j]![0]
        if (end) ch.push(o); else ch.unshift(o)
      }
    }
    out.push(ch)
  })
  return out
}

/** Chords joined through junctions onto the stroke that carries on most nearly straight (pattern lines break an arc's strokes). */
function smoothChains(segs: Seg[], q = 0.05): Point[][] {
  const key = keyOf(q), adj = adjacency(segs, key), used = new Set<number>(), out: Point[][] = []
  const heading = (u: Point, v: Point) => Math.atan2(v.y - u.y, v.x - u.x)
  segs.forEach(([a, b], i) => {
    if (used.has(i)) return
    used.add(i)
    const ch = [a, b]
    for (const end of [1, 0]) {
      for (;;) {
        const [p, p0] = end ? [ch[ch.length - 1]!, ch[ch.length - 2]!] : [ch[0]!, ch[1]!]
        const h = heading(p0, p)
        let best: [number, number, Point] | null = null
        for (const j of adj.get(key(p)) ?? []) {
          if (used.has(j)) continue
          const o = key(segs[j]![0]) === key(p) ? segs[j]![1] : segs[j]![0]
          const t = Math.abs(wrap(deg(heading(p, o) - h)))
          if (t <= DRAWN_ARC_TURN && (best === null || t < best[0])) best = [t, j, o]
        }
        if (!best) break
        used.add(best[1])
        if (end) ch.push(best[2]); else ch.unshift(best[2])
      }
    }
    out.push(ch)
  })
  return out
}

function arcsOf(chs: Point[][], minR: number): DrawnArc[] {
  const out: DrawnArc[] = []
  for (const raw of chs) {
    const ch = raw.filter((p, k) => k === 0 || dist(p, raw[k - 1]!) > 0.05)
    const n = ch.length
    if (n < 4) continue
    const turn = (i: number) => wrap(deg(Math.atan2(ch[i + 1]!.y - ch[i]!.y, ch[i + 1]!.x - ch[i]!.x) - Math.atan2(ch[i]!.y - ch[i - 1]!.y, ch[i]!.x - ch[i - 1]!.x)))
    const t = [0, ...Array.from({ length: n - 2 }, (_, k) => turn(k + 1)), 0]
    let i = 1
    while (i < n - 1) {
      if (!(Math.abs(t[i]!) >= 0.2 && Math.abs(t[i]!) <= DRAWN_ARC_TURN)) { i++; continue }
      let j = i
      while (j + 1 < n - 1 && Math.abs(t[j + 1]!) >= 0.2 && Math.abs(t[j + 1]!) <= DRAWN_ARC_TURN && t[j + 1]! * t[i]! > 0) j++
      let run = ch.slice(i, j + 1)
      let e = run.slice(1).map((v, k) => dist(run[k]!, v))
      if (!e.length) e = [0]
      if (e[0] && dist(ch[i - 1]!, ch[i]!) <= DRAWN_ARC_EVEN * Math.min(...e)) run = [ch[i - 1]!, ...run]
      if (e[0] && dist(ch[j]!, ch[j + 1]!) <= DRAWN_ARC_EVEN * Math.min(...e)) run = [...run, ch[j + 1]!]
      e = run.slice(1).map((v, k) => dist(run[k]!, v))
      const even = run.length >= 4 && Math.min(...e) > 0 && Math.max(...e) <= DRAWN_ARC_EVEN * Math.min(...e)
      const c = even ? fitCircle(run) : null
      if (c && c.r >= minR && c.miss <= Math.max(DRAWN_ARC_FIT[0], DRAWN_ARC_FIT[1] * c.r)) {
        const a0 = Math.atan2(run[0]!.y - c.cy, run[0]!.x - c.cx), a1 = Math.atan2(run[run.length - 1]!.y - c.cy, run[run.length - 1]!.x - c.cx)
        let sweep = mod(a1 - a0, 2 * Math.PI)
        if (t[i]! < 0) sweep -= 2 * Math.PI
        if (Math.abs(deg(sweep)) >= DRAWN_ARC_SWEEP) out.push({ cx: c.cx, cy: c.cy, r: c.r, a0, sweep, pts: run })
      }
      i = j + 1
    }
  }
  return out
}

/** The architect's arcs from its strokes, also where pattern lines break an arc into one-chord strokes. */
export function drawnArcs(segs: ReadonlyArray<Seg>, minRadiusPoints: number): DrawnArc[] {
  const s = segs.filter(([a, b]) => dist(a, b) > 1e-3) as Seg[]
  const out = arcsOf(chains(s), minRadiusPoints)
  for (const a of arcsOf(smoothChains(s), minRadiusPoints))
    if (!out.some((b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.02 * a.r && Math.abs(a.r - b.r) < 0.02 * a.r)) out.push(a)
  return out
}

function onArc(a: DrawnArc, p: Point, tol: number): number | null {
  if (Math.abs(Math.hypot(p.x - a.cx, p.y - a.cy) - a.r) > tol) return null
  let u = mod(Math.atan2(p.y - a.cy, p.x - a.cx) - a.a0, 2 * Math.PI)
  if (a.sweep < 0) u = mod(-u, 2 * Math.PI)
  const span = Math.abs(a.sweep), slack = tol / a.r
  if (u > span + slack && u < 2 * Math.PI - slack) return null
  return u <= span + slack ? u : u - 2 * Math.PI
}

function meet(p: Point, d: Point, q: Point, e: Point): Point | null {
  const den = d.x * e.y - d.y * e.x
  if (Math.abs(den) < 1e-9) return null
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den
  return { x: p.x + t * d.x, y: p.y + t * d.y }
}

export interface SnappedCurve { points: Point[]; arcs: Array<{ cx: number; cy: number; r: number; sweepDeg: number; length: number }> }

/**
 * One closed outline with each clicked curve put on the architect's arc. A
 * curve whose sides would move more than `tol` to become tangents stays as
 * clicked. Arcs are reported with radius and length (pt).
 */
export function snapCurve(input: readonly Point[], drawn: readonly DrawnArc[], tol: number): SnappedCurve {
  let pts = input.map((p) => ({ x: p.x, y: p.y }))
  const used: DrawnArc[] = []
  for (let iter = 0; iter < drawn.length + 1; iter++) {
    const n = pts.length
    let hit: [DrawnArc, number] | null = null
    for (const a of drawn) {
      if (used.includes(a)) continue
      for (let i = 0; i < n; i++) {
        const u0 = onArc(a, pts[i]!, tol), u1 = onArc(a, pts[(i + 1) % n]!, tol)
        if (u0 === null || u1 === null) continue
        if (deg(Math.abs(u1 - u0)) < 1e-6 && dist(pts[i]!, pts[(i + 1) % n]!) < tol) continue
        hit = [a, i]; break
      }
      if (hit) break
    }
    if (!hit) break
    const [a, i] = hit
    const c = { x: a.cx, y: a.cy }, r = a.r
    const on = (p: Point) => Math.abs(dist(p, c) - r) <= tol
    const P = (q: number) => pts[mod(q, n)]!
    const near = (u: Point, v: Point) => {
      const t = mod(Math.abs(Math.atan2(u.y - c.y, u.x - c.x) - Math.atan2(v.y - c.y, v.x - c.x)), 2 * Math.PI)
      return Math.min(t, 2 * Math.PI - t) <= (SNAP_STEP_DEG * Math.PI) / 180
    }
    let lo = i, hi = i + 1
    while (hi - lo < n - 3 && on(P(hi + 1)) && near(P(hi), P(hi + 1))) hi++
    while (hi - lo < n - 3 && on(P(lo - 1)) && near(P(lo), P(lo - 1))) lo--
    const din = { x: P(lo).x - P(lo - 1).x, y: P(lo).y - P(lo - 1).y }, dout = { x: P(hi + 1).x - P(hi).x, y: P(hi + 1).y - P(hi).y }
    type Side = { p: Point; u: Point; shift: number; touch: Point; corner: boolean }
    const tangent = (p: Point, d: Point): Side => {
      const L = Math.hypot(d.x, d.y), u = { x: d.x / L, y: d.y / L }, nrm = { x: -u.y, y: u.x }
      const off = (c.x - p.x) * nrm.x + (c.y - p.y) * nrm.y
      const s = off < 0 ? r : -r, shift = off + s
      return { p: { x: p.x + shift * nrm.x, y: p.y + shift * nrm.y }, u, shift: Math.abs(shift), touch: { x: c.x + s * nrm.x, y: c.y + s * nrm.y }, corner: false }
    }
    const corner = (p: Point, d: Point, end: Point): Side | null => {
      const L = Math.hypot(d.x, d.y), u = { x: d.x / L, y: d.y / L }
      const fx = p.x - c.x, fy = p.y - c.y, bq = fx * u.x + fy * u.y, disc = bq * bq - (fx * fx + fy * fy - r * r)
      if (disc < 0) return null
      const hits = [-bq - Math.sqrt(disc), -bq + Math.sqrt(disc)].map((t) => ({ x: p.x + t * u.x, y: p.y + t * u.y }))
      const q = hits.reduce((x, y) => (dist(y, end) < dist(x, end) ? y : x))
      return dist(q, end) <= tol ? { p, u, shift: 0, touch: q, corner: true } : null
    }
    const sides = ([[P(lo - 1), din, P(lo)], [P(hi), dout, P(hi)]] as const).map(([p0, d, end]) => {
      const t = tangent(p0, d)
      return t.shift <= tol ? t : corner(p0, d, end)
    })
    if (sides[0] === null || sides[1] === null) { used.push(a); continue }
    const [sin, sout] = sides as [Side, Side]
    const slide = (t: Point, u: Point, far: Point, beyond: Point): Point => {
      if (dist(far, beyond) < 2 * tol) { const k = (far.x - t.x) * u.x + (far.y - t.y) * u.y; return { x: t.x + u.x * k, y: t.y + u.y * k } }
      return meet(t, u, beyond, { x: far.x - beyond.x, y: far.y - beyond.y }) ?? far
    }
    const prev = slide(sin.p, sin.u, P(lo - 1), P(lo - 2)), nxt = slide(sout.p, sout.u, P(hi + 1), P(hi + 2))
    const a0 = Math.atan2(sin.touch.y - c.y, sin.touch.x - c.x), a1 = Math.atan2(sout.touch.y - c.y, sout.touch.x - c.x)
    let turn = Math.atan2(sin.u.x * sout.u.y - sin.u.y * sout.u.x, sin.u.x * sout.u.x + sin.u.y * sout.u.y)
    if (sin.corner || sout.corner) {
      turn = 0
      for (let q = lo; q < hi; q++) turn += mod(Math.atan2(P(q + 1).y - c.y, P(q + 1).x - c.x) - Math.atan2(P(q).y - c.y, P(q).x - c.x) + Math.PI, 2 * Math.PI) - Math.PI
    }
    let sweep = mod(a1 - a0, 2 * Math.PI)
    if (turn < 0) sweep -= 2 * Math.PI
    const k = Math.max(2, Math.floor(Math.abs(deg(sweep)) / ARC_STEP))
    const arc = Array.from({ length: k + 1 }, (_, q) => ({ x: c.x + r * Math.cos(a0 + (sweep * q) / k), y: c.y + r * Math.sin(a0 + (sweep * q) / k) }))
    const keep: Point[] = []
    for (let q = hi + 2; q < lo - 1 + n; q++) keep.push(P(q))
    pts = [prev, ...arc, nxt, ...keep]
    used.push(a)
  }
  const kept = used.filter((a) => pts.some((p) => Math.abs(dist(p, { x: a.cx, y: a.cy }) - a.r) < 1e-6))
  return {
    points: pts,
    arcs: kept.map((a) => {
      const on = pts.filter((p) => Math.abs(dist(p, { x: a.cx, y: a.cy }) - a.r) < 1e-6)
      let s = 0
      for (let q = 1; q < on.length; q++) s += mod(Math.atan2(on[q]!.y - a.cy, on[q]!.x - a.cx) - Math.atan2(on[q - 1]!.y - a.cy, on[q - 1]!.x - a.cx) + Math.PI, 2 * Math.PI) - Math.PI
      return { cx: a.cx, cy: a.cy, r: a.r, sweepDeg: deg(s), length: Math.abs(s) * a.r }
    }),
  }
}

/** Inches: one arc may stand for several, or for a faceted curve, when it stays this close to the drawn line. */
export const SIMPLIFY_TOL_IN = 0.5

export interface Simplified { radius: number; sweepDeg: number; length: number; arcsMerged: number; faceted: boolean; maxDeviation: number }

/**
 * Curves made simple (Aaron, Dec 7: "If the architect doesn't draw a true
 * curve or multiple arcs can be combined into one with minimal visual impact,
 * we should simplify it."). A run of points along an outline that turns the
 * same way at every point (two or more arcs in a row, or facets nobody drew as
 * an arc) becomes one arc when that arc stays within tol of every point and
 * of the middle of every piece between them. A reverse curve (the turn changes
 * side) is never one arc. `drawn` are the arcs the points were put on, to
 * count how many became one. Lengths in the points' units.
 */
export function simplifyCurves(input: readonly Point[], drawn: ReadonlyArray<{ cx: number; cy: number; r: number }>, tol: number): { points: Point[]; simplified: Simplified[] } {
  const n = input.length
  if (n < 5) return { points: [...input], simplified: [] }
  const turnAt = (i: number) => {
    const a = input[(i - 1 + n) % n]!, b = input[i]!, c = input[(i + 1) % n]!
    return wrap(deg(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)))
  }
  const t = input.map((_, i) => turnAt(i))
  const curving = (i: number) => Math.abs(t[i]!) >= 0.2 && Math.abs(t[i]!) <= DRAWN_ARC_TURN
  // Start at a point that is not inside a run, so no run wraps round the start.
  const start = t.findIndex((_, i) => !curving(i))
  if (start < 0) return { points: [...input], simplified: [] }
  const order = Array.from({ length: n }, (_, k) => (start + k) % n)
  const out: Point[] = [], simplified: Simplified[] = []
  let k = 0
  while (k < n) {
    const i = order[k]!
    out.push(input[i]!)
    // A run: the points after i that curve the same way, then the point where the curve ends.
    let j = k + 1
    while (j < n && curving(order[j]!) && Math.sign(t[order[j]!]!) === Math.sign(t[order[k + 1] ?? i]!)) j++
    if (j - k - 1 < 3) { k++; continue }
    const run = order.slice(k + 1, j).map((q) => input[q]!)
    const c = fitCircle(run)
    if (c) {
      const mids = run.slice(1).map((p, q) => ({ x: (p.x + run[q]!.x) / 2, y: (p.y + run[q]!.y) / 2 }))
      const dev = Math.max(...[...run, ...mids].map((p) => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r)))
      const on = new Set<number>()
      let faceted = false
      for (const p of run) {
        const a = drawn.findIndex((d) => Math.abs(Math.hypot(p.x - d.cx, p.y - d.cy) - d.r) < 1e-6)
        if (a < 0) faceted = true; else on.add(a)
      }
      if (dev <= tol && (on.size >= 2 || faceted)) {
        const p0 = run[0]!, p1 = run[run.length - 1]!
        const a0 = Math.atan2(p0.y - c.cy, p0.x - c.cx), a1 = Math.atan2(p1.y - c.cy, p1.x - c.cx)
        let sweep = mod(a1 - a0, 2 * Math.PI)
        if (t[order[k + 1]!]! < 0) sweep -= 2 * Math.PI
        const steps = Math.max(2, Math.floor(Math.abs(deg(sweep)) / ARC_STEP))
        out.push(p0)
        for (let q = 1; q < steps; q++) out.push({ x: c.cx + c.r * Math.cos(a0 + (sweep * q) / steps), y: c.cy + c.r * Math.sin(a0 + (sweep * q) / steps) })
        out.push(p1)
        simplified.push({ radius: c.r, sweepDeg: deg(sweep), length: Math.abs(sweep) * c.r, arcsMerged: on.size, faceted, maxDeviation: dev })
        k = j
        continue
      }
    }
    // One arc cannot follow the whole run: keep it as drawn, and never try a tail of it (that only nibbles at the joint).
    out.push(...run)
    k = j
  }
  return { points: out, simplified }
}
