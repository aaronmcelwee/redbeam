/**
 * Each side of a traced area checked against the architect's own lines.
 *
 * Ported from the submittal pipeline (maxxit-submittals pipeline/pdfgate/
 * boundary.py), so precon and the submittal judge a side the same way. The
 * estimator's area says what is in scope, never where its edge is. For each
 * straight side, every architect stroke running along it within a band is
 * gathered, joined into lines, and each line gets a class from what is drawn:
 *
 *   boundary:     'pattern ends'  the ceiling's own pattern lines stop on it, from the scope's side
 *                 'wall face'     the wall pen (or a halftone as heavy), the face toward the ceiling
 *                 'ceiling edge'  the ceiling pen, solid, along the side, no pattern either side
 *                 'pattern edge'  the last of an even run of the ceiling's own pattern lines
 *                 'glazing'       three or more long thin lines close together
 *   not boundary: 'pattern', 'pattern runs on', 'dimension', 'dashed', 'note',
 *                 'linear element', 'markup', 'fragment', 'other'
 *
 * The side is matched to the boundary line with the most cover nearest the
 * estimator's line: 'verified' (covers nearly all of it), 'partial' or 'none'.
 * Curved sides, hatched bands and poché are later steps (their own changes).
 *
 * Units: PDF points, any y direction, as long as segments, words, the side and
 * the scope share it.
 */
import { pointInPolygon, type Point, type Polygon } from './geometry.js'

/** One architect stroke with its pen. `grey`: halftone; `colour`: a coloured mark-up. */
export interface PenSeg {
  x1: number; y1: number; x2: number; y2: number
  /** Stroke width, pt. */
  w: number
  dashed: boolean
  /** 0xRRGGBB. */
  rgb: number
}

/** A word on the sheet, its box in the same units. */
export interface SheetWord { text: string; x0: number; y0: number; x1: number; y1: number }

export type LineClass =
  | 'pattern ends' | 'wall face' | 'ceiling edge' | 'pattern edge' | 'glazing'
  | 'pattern' | 'pattern runs on' | 'dimension' | 'dashed' | 'note' | 'linear element' | 'markup' | 'fragment' | 'other'
  | 'joint' | 'limit line'

export type Verdict = 'verified' | 'partial' | 'none'

export interface SideLine { class: LineClass; why: string; offPt: number; cover: number; pen: string; w: number }

export interface SideCheck {
  verdict: Verdict
  why: string
  /** The matched line across the side's length, where the side should be. */
  line?: [Point, Point]
  matched?: SideLine & { gaps: Array<[number, number]> }
  /** Every line seen near the side, nearest first. */
  lines: SideLine[]
  beyond?: 'solid' | 'continues'
}

const ANG = 6
const JOIN = 1
const SAME = 0.35
export const COVER_OK = 0.9
export const COVER_PART = 0.5
export const BAND_IN = 24
const PRIORITY: Record<string, number> = { 'pattern ends': 0, 'wall face': 1, 'ceiling edge': 2, 'pattern edge': 2, glazing: 3 }
export const BOUNDARY_CLASSES: readonly LineClass[] = ['pattern ends', 'wall face', 'ceiling edge', 'pattern edge', 'glazing']
const PEN_SHARE = 0.25
const LIMIT_W = 1.5
const DEEP_IN = 6
const RUN_N = 4
const RUN_TOL = 0.3
const REACH_IN = 6
const PIECE_IN = 0.75
const SMALL_GAP_IN = 6

const cosd = (d: number) => Math.cos((d * Math.PI) / 180)
const len = (s: PenSeg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
const unit = (a: Point, b: Point): [Point, number] => {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1
  return [{ x: dx / L, y: dy / L }, L]
}
const maxc = (rgb: number) => Math.max((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255)
const minc = (rgb: number) => Math.min((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255)
const r2 = (x: number) => Math.round(x * 100) / 100
const ringArea = (r: Polygon) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]!; return s + p.x * q.y - q.x * p.y }, 0) / 2

export interface Pens { wall: number | null; ceiling: number | null; notes: number[] }

/** The black solid pens by length drawn: the heaviest common one is the wall, the most used lighter one the ceiling. */
export function sheetPens(segs: readonly PenSeg[]): Pens {
  const tot = new Map<number, number>()
  for (const s of segs) {
    if (s.dashed || maxc(s.rgb) >= 40) continue
    const L = len(s)
    if (L >= 2) tot.set(r2(s.w), (tot.get(r2(s.w)) ?? 0) + L)
  }
  if (tot.size === 0) return { wall: null, ceiling: null, notes: [] }
  const heavy = [...tot].filter(([w]) => w >= 0.7)
  const wall = heavy.length ? heavy.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : Math.max(...tot.keys())
  const light = [...tot].filter(([w]) => w < wall)
  const ceiling = light.length ? light.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : null
  return { wall, ceiling, notes: [...tot.keys()].filter((w) => ceiling !== null && ceiling < w && w < wall).sort((a, b) => a - b) }
}

type PenKind = 'markup' | 'dashed' | 'wall' | 'ceiling' | 'note' | 'thin'

function penKind(s: PenSeg, pn: Pens): PenKind {
  if (maxc(s.rgb) - minc(s.rgb) > 40) return 'markup'
  const grey = maxc(s.rgb) >= 40
  if (s.dashed) return 'dashed'
  const w = r2(s.w)
  if (pn.wall !== null && (w === pn.wall || (grey && w >= pn.wall * 0.9))) return 'wall'
  if (pn.ceiling !== null && Math.abs(w - pn.ceiling) < 0.02 && !grey) return 'ceiling'
  if (pn.notes.includes(w)) return 'note'
  return 'thin'
}
const sig = (s: PenSeg, pn: Pens) => `${penKind(s, pn)}|${r2(s.w)}|${maxc(s.rgb) >= 40}`

/** The sheet's strokes, findable by place (a uniform grid of buckets). */
export class SheetLines {
  readonly segs: PenSeg[]
  readonly pens: Pens
  readonly words: SheetWord[]
  private cell: number
  private grid = new Map<string, number[]>()
  /** Set per check: the scope and its pattern pens, points per inch. */
  scope: Polygon[] = []
  patternPen: Set<string> | null = null
  ppi: number | null = null
  /** Filled shapes (poché: a wall or column cut drawn solid), as rings. */
  readonly solids: Polygon[]

  constructor(segs: readonly PenSeg[], words: readonly SheetWord[] = [], cell = 24, solids: readonly Polygon[] = []) {
    this.solids = solids.filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0.5)
    this.segs = segs.filter((s) => len(s) > 0.3)
    this.pens = sheetPens(this.segs)
    this.words = [...words]
    this.cell = cell
    this.segs.forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.x1, s.x2) / cell), x1 = Math.floor(Math.max(s.x1, s.x2) / cell)
      const y0 = Math.floor(Math.min(s.y1, s.y2) / cell), y1 = Math.floor(Math.max(s.y1, s.y2) / cell)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = `${x},${y}`
        const b = this.grid.get(k)
        if (b) b.push(i); else this.grid.set(k, [i])
      }
    })
  }

  /** Strokes whose cells meet the box. */
  near(x0: number, y0: number, x1: number, y1: number): PenSeg[] {
    const seen = new Set<number>(), out: PenSeg[] = []
    const c = this.cell
    for (let x = Math.floor(Math.min(x0, x1) / c); x <= Math.floor(Math.max(x0, x1) / c); x++)
      for (let y = Math.floor(Math.min(y0, y1) / c); y <= Math.floor(Math.max(y0, y1) / c); y++)
        for (const i of this.grid.get(`${x},${y}`) ?? []) if (!seen.has(i)) { seen.add(i); out.push(this.segs[i]!) }
    return out
  }

  inSolid(p: Point): boolean {
    return this.solids.some((r) => pointInPolygon(p, r))
  }

  inScope(p: Point): boolean {
    let k = 0
    for (const r of this.scope) if (pointInPolygon(p, r)) k++
    return k % 2 === 1
  }
}

interface Group {
  off: number; slope: number; pen: PenKind | 'hatch' | 'solid'; w: number
  spans: Array<[number, number]>; segs: PenSeg[]; cover: number; L: number
  class?: LineClass; why?: string; ends?: number; through?: number
}

const across = (g: Group, t: number) => g.off + g.slope * (t - g.L / 2)

interface Frame { a: Point; u: Point; n: Point; L: number }

const local = (f: Frame, p: Point): [number, number] => {
  const dx = p.x - f.a.x, dy = p.y - f.a.y
  return [dx * f.u.x + dy * f.u.y, dx * f.n.x + dy * f.n.y]
}

function segNearBox(P: SheetLines, pts: Point[], pad: number): PenSeg[] {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  return P.near(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad)
}

/** Distance from p to segment ab. */
function distSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

/** The architect's lines along one straight side, within `band` across. */
export function linesAlong(a: Point, b: Point, P: SheetLines, band: number): { groups: Group[]; f: Frame } {
  const [u, L] = unit(a, b), n = { x: -u.y, y: u.x }
  const f: Frame = { a, u, n, L }
  const groups: Group[] = []
  const cands = segNearBox(P, [a, b], band).sort((p, q) => len(q) - len(p))
  for (const s of cands) {
    let [v, l] = unit({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })
    const dot = v.x * u.x + v.y * u.y
    if (Math.abs(dot) < cosd(ANG)) continue
    if (dot < 0) v = { x: -v.x, y: -v.y }
    const [tp, op] = local(f, { x: s.x1, y: s.y1 }), [tq, oq] = local(f, { x: s.x2, y: s.y2 })
    const tm = (tp + tq) / 2, om = (op + oq) / 2
    const slope = (v.x * n.x + v.y * n.y) / (v.x * u.x + v.y * u.y)
    const off = om - slope * (tm - L / 2)
    if (Math.abs(off) > band) continue
    const t0 = Math.max(Math.min(tp, tq), 0), t1 = Math.min(Math.max(tp, tq), L)
    if (t1 - t0 <= 0) continue
    const kind = penKind(s, P.pens)
    let g = groups.find((g) => g.pen === kind && Math.abs(g.off + g.slope * (tm - L / 2) - om) < SAME && (l < 6 || Math.abs(g.slope - slope) < 0.01))
    if (!g) { g = { off, slope, pen: kind, w: r2(s.w), spans: [], segs: [], cover: 0, L }; groups.push(g) }
    g.spans.push([t0, t1]); g.segs.push(s)
  }
  for (const g of groups) {
    const sp = [...g.spans].sort((x, y) => x[0] - y[0]), out: Array<[number, number]> = [[sp[0]![0], sp[0]![1]]]
    for (const [t0, t1] of sp.slice(1)) {
      const last = out[out.length - 1]!
      if (t0 - last[1] <= JOIN) last[1] = Math.max(last[1], t1); else out.push([t0, t1])
    }
    g.spans = out
    g.cover = L ? out.reduce((s, [x, y]) => s + y - x, 0) / L : 0
  }
  return { groups, f }
}

/** Another stroke carries on from end o of s in its direction: s is one piece of a longer line. */
function goesOn(s: PenSeg, o: Point, v: Point, P: SheetLines): boolean {
  const other = o.x === s.x1 && o.y === s.y1 ? { x: s.x2, y: s.y2 } : { x: s.x1, y: s.y1 }
  const w = (o.x - other.x) * v.x + (o.y - other.y) * v.y > 0 ? 1 : -1
  for (const x of P.near(o.x - 0.6, o.y - 0.6, o.x + 0.6, o.y + 0.6)) {
    if (x === s) continue
    for (const [p, q] of [[{ x: x.x1, y: x.y1 }, { x: x.x2, y: x.y2 }], [{ x: x.x2, y: x.y2 }, { x: x.x1, y: x.y1 }]] as const) {
      if (Math.hypot(p.x - o.x, p.y - o.y) < 0.6 && Math.hypot(q.x - o.x, q.y - o.y) > 1) {
        const [y] = unit(p, q)
        if ((y.x * v.x + y.y * v.y) * w > cosd(3)) return true
      }
    }
  }
  return false
}

/** The pens the scope's own pattern is drawn in (those inside it at least PEN_SHARE as long as the longest). */
export function scopePen(P: SheetLines): Set<string> | null {
  const pts = P.scope.flat()
  if (!pts.length) return null
  const tot = new Map<string, number>()
  for (const s of segNearBox(P, pts, 0)) {
    const k = penKind(s, P.pens)
    if (k === 'markup' || k === 'dashed') continue
    if (P.inScope({ x: s.x1, y: s.y1 }) && P.inScope({ x: s.x2, y: s.y2 })) tot.set(sig(s, P.pens), (tot.get(sig(s, P.pens)) ?? 0) + len(s))
  }
  if (!tot.size) return null
  const top = Math.max(...tot.values())
  return new Set([...tot].filter(([, v]) => v >= PEN_SHARE * top).map(([k]) => k))
}

const nearGroup = (P: SheetLines, g: Group, pad: number) => segNearBox(P, g.segs.flatMap((s) => [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]), pad)

function endsOn(g: Group, f: Frame, P: SheetLines, inward: number, groups: Group[]): [number, number] {
  const others = groups.filter((h) => h !== g && h.cover >= 0.1 && Math.abs(h.off - g.off) > 0.5 && Math.abs(h.off - g.off) < 8)
  const ins = new Set<number>(), outs = new Set<number>()
  for (const s of nearGroup(P, g, 0.8)) {
    const [v, l] = unit({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })
    const k = penKind(s, P.pens)
    if (Math.abs(v.x * f.u.x + v.y * f.u.y) > cosd(20) || l < 3 || k === 'markup' || k === 'dashed') continue
    for (const [e, o] of [[{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }], [{ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }]] as const) {
      const [te, oe] = local(f, e), [to, oo] = local(f, o)
      if (l <= 8 && others.some((h) => Math.abs(oo - across(h, to)) < 0.6) && !goesOn(s, o, v, P)) break
      if (Math.abs(oe - across(g, te)) < 0.8 && te > 2 && te < g.L - 2) {
        const d = (oo - across(g, to)) * inward
        if (d > 2) { if (P.patternPen === null || P.patternPen.has(sig(s, P.pens))) ins.add(Math.round(te)); break }
        if (d < -2) { outs.add(Math.round(te)); break }
      }
    }
  }
  const both = [...ins].filter((t) => [...outs].some((x) => Math.abs(t - x) <= 1))
  return [ins.size - both.length, both.length]
}

function reachesIn(s: PenSeg, f: Frame, P: SheetLines, g: Group): boolean {
  if (!P.scope.length || !P.ppi) return true
  const p = { x: s.x1, y: s.y1 }, q = { x: s.x2, y: s.y2 }
  const inner = P.inScope(p) ? p : P.inScope(q) ? q : null
  if (!inner) return true
  const [t, o] = local(f, inner)
  if (Math.abs(o - across(g, t)) >= DEEP_IN * P.ppi) return true
  const [v] = inner === p ? unit(q, p) : unit(p, q)
  return goesOn(s, inner, v, P)
}

function crossed(g: Group, f: Frame, P: SheetLines): number {
  const at = new Set<number>()
  for (const s of nearGroup(P, g, 0.8)) {
    const [v, l] = unit({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })
    if (Math.abs(v.x * f.u.x + v.y * f.u.y) > cosd(20) || l < 6 || penKind(s, P.pens) !== 'ceiling') continue
    if (P.patternPen !== null && !P.patternPen.has(sig(s, P.pens))) continue
    const [t1, o1] = local(f, { x: s.x1, y: s.y1 }), [t2, o2] = local(f, { x: s.x2, y: s.y2 })
    const d1 = o1 - across(g, t1), d2 = o2 - across(g, t2)
    if (d1 * d2 < 0 && Math.min(Math.abs(d1), Math.abs(d2)) > 2 && (t1 + t2) / 2 > 2 && (t1 + t2) / 2 < g.L - 2) {
      if (!reachesIn(s, f, P, g)) continue
      at.add(Math.round((t1 + t2) / 2))
    }
  }
  return at.size
}

function boxes(g: Group, groups: Group[], f: Frame, P: SheetLines): number {
  const others = groups.filter((h) => h !== g && h.cover >= 0.1 && Math.abs(h.off - g.off) > 0.5 && Math.abs(h.off - g.off) < 8)
  if (!others.length) return 0
  const at = new Set<number>()
  for (const s of nearGroup(P, g, 0.8)) {
    const [v, l] = unit({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })
    if (Math.abs(v.x * f.u.x + v.y * f.u.y) > cosd(20) || l > 8) continue
    for (const [e, o] of [[{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }], [{ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }]] as const) {
      const [te, oe] = local(f, e), [to, oo] = local(f, o)
      if (Math.abs(oe - across(g, te)) < 0.6 && others.some((h) => Math.abs(oo - across(h, to)) < 0.6)) { at.add(Math.round(te * 2)); break }
    }
  }
  return at.size
}

function isDimension(g: Group, f: Frame, P: SheetLines): boolean {
  for (const w of P.words) {
    if (!/\d/.test(w.text) || !/['"\-/]/.test(w.text)) continue
    const [t, o] = local(f, { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 })
    if (g.spans.some(([t0, t1]) => t0 <= t && t <= t1) && Math.abs(o - across(g, t)) < 1.5 * Math.max(Math.abs(w.y1 - w.y0), 3)) return true
  }
  return false
}

function farFace(g: Group, long: Group[], inward: number): boolean {
  const faces = long.filter((h) => h.pen === 'wall')
  if (faces.length < 2) return false
  const near = faces.reduce((a, b) => (b.off * inward > a.off * inward ? b : a))
  return faces.some((h) => h !== near && Math.abs(h.off - g.off) < SAME)
}

function evenRun(offs: number[], o: number): number[] {
  const i = offs.indexOf(o)
  let best: number[] = []
  for (const j of [i - 1, i + 1]) {
    if (j < 0 || j >= offs.length) continue
    const gap = Math.abs(offs[j]! - o)
    if (gap <= 0.8) continue
    const run = [o]
    let k = i
    while (k + 1 < offs.length && Math.abs(offs[k + 1]! - offs[k]! - gap) <= RUN_TOL) { k++; run.push(offs[k]!) }
    k = i
    while (k - 1 >= 0 && Math.abs(offs[k]! - offs[k - 1]! - gap) <= RUN_TOL) { k--; run.unshift(offs[k]!) }
    if (run.length > best.length) best = run
  }
  return best
}

function lastOfRun(g: Group, offs: number[], inward: number, P: SheetLines, groups: Group[]): boolean {
  if (!P.patternPen || !g.segs.length || !P.patternPen.has(sig(g.segs[0]!, P.pens))) return false
  if (offs.length < RUN_N || !offs.includes(g.off)) return false
  if (!offs.every((o) => o === g.off || (o - g.off) * inward > 0)) return false
  const gap = Math.min(...offs.slice(1).map((b, i) => Math.abs(b - offs[i]!)))
  return !groups.some((h) => h !== g && h.cover >= 0.5 && (g.off - h.off) * inward > 0 && (g.off - h.off) * inward <= 1.5 * gap)
}

/** Each line's class and the reason, in words. */
export function classify(groups: Group[], f: Frame, P: SheetLines, inward: number, sideLen: number): Group[] {
  for (const g of groups) {
    if (g.cover < 0.25) { g.class = 'fragment'; g.why = `${Math.round(g.cover * 100)}% of the side: a piece of something else`; continue }
    const long = groups.filter((h) => h.cover >= 0.25)
    const fam = long.filter((h) => h !== g && h.pen === g.pen && h.pen !== 'wall')
    let offs = [g.off, ...fam.map((h) => h.off)].sort((x, y) => x - y)
    let gaps = offs.slice(1).map((y, i) => Math.round((y - offs[i]!) * 10) / 10)
    const run = evenRun(offs, g.off)
    const allEven = offs.length >= 4 && Math.max(...gaps) - Math.min(...gaps) < 0.6 && Math.min(...gaps) > 0.8
    const even = allEven || run.length >= RUN_N
    if (!allEven && run.length) { offs = run; gaps = run.slice(1).map((y, i) => Math.round((y - run[i]!) * 10) / 10) }
    const tight = groups.filter((h) => Math.abs(h.off - g.off) < 3 && h.cover >= 0.8 && (h.pen === 'thin' || h.pen === 'ceiling' || h.pen === 'note'))
    const plain = g.pen !== 'dashed' && g.pen !== 'markup'
    const [ends, paired] = plain ? endsOn(g, f, P, inward, groups) : [0, 0]
    g.ends = ends
    const nbox = plain ? boxes(g, groups, f, P) : 0
    const through = (g.through = (plain && g.pen !== 'wall' ? crossed(g, f, P) : 0) + paired)
    let c: LineClass, why: string
    if (g.pen === 'markup') { c = 'markup'; why = "a coloured line: someone's mark-up, not the architect's drawing" }
    else if (g.pen === 'dashed') { c = 'dashed'; why = 'dashed: overhead, hidden or a grid line' }
    else if (through >= 2 && through >= ends) { c = 'pattern runs on'; why = `${through} ceiling pattern lines run on through it: the ceiling goes on beyond (a match or phase line?)` }
    else if (ends >= 2) { c = 'pattern ends'; why = `${ends} ceiling pattern lines stop on it from the scope side` }
    else if (nbox >= Math.max(5, 0.04 * g.cover * sideLen)) { c = 'linear element'; why = `edge of a row of ${nbox} short boxes: a linear diffuser, light, slot or grille` }
    else if (g.pen === 'wall') {
      const faces = long.filter((h) => h.pen === 'wall')
      const face = faces.length ? faces.reduce((a, b) => (b.off * inward > a.off * inward ? b : a)) : g
      ;[c, why] = face === g ? ['wall face', 'wall pen, the face toward the ceiling'] : ['other', 'wall pen, the far face of the wall']
    }
    else if (even && lastOfRun(g, offs, inward, P, groups)) { c = 'pattern edge'; why = `the last of ${offs.length} parallel lines ${gaps[0]} pt apart in the ceiling's own pen, none beyond it: where the pattern stops` }
    else if (even) { c = 'pattern'; why = `one of ${offs.length} parallel lines ${gaps[0]} pt apart: a tile, hatch or ceiling grid` }
    else if (isDimension(g, f, P)) { c = 'dimension'; why = 'a number written along it' }
    else if (tight.length >= 3 && tight.includes(g)) { c = 'glazing'; why = `${tight.length} long thin lines together: a frame or glazing` }
    else if (g.pen === 'ceiling' && g.cover >= COVER_PART && farFace(g, long, inward)) { c = 'other'; why = 'ceiling pen on the far face of a wall' }
    else if (g.pen === 'ceiling' && g.cover >= COVER_PART) { c = 'ceiling edge'; why = 'ceiling pen, solid, along the side' }
    else if (g.pen === 'note') { c = 'note'; why = 'notes pen: a leader, tag or symbol' }
    else { c = 'other'; why = `${g.pen} pen, ${Math.round(g.cover * 100)}% of the side` }
    g.class = c; g.why = why
  }
  return groups
}

const HATCH_MAX_IN = 24
const HATCH_STROKE = 6
const SOLID_IN = 6
const HATCH_ANG = 8
const POCHE_IN = 1

/**
 * The side runs along the face of a solid fill (poché) beyond it: a wall or
 * column cut. CL03's grey piers between window bays left 26 sides open until
 * they were read this way.
 */
export function pocheFace(f: Frame, P: SheetLines, band: number, inward: number): Group | null {
  if (!P.solids.length || f.L <= 0) return null
  const d = POCHE_IN * band / BAND_IN
  const k = Math.max(4, Math.floor(f.L / (d || 1)))
  let hit = 0
  const spans: Array<[number, number]> = []
  for (let i = 0; i < k; i++) {
    const t = (i + 0.5) / k * f.L
    const p = { x: f.a.x + f.u.x * t, y: f.a.y + f.u.y * t }
    const out = { x: p.x - f.n.x * inward * d, y: p.y - f.n.y * inward * d }
    const inn = { x: p.x + f.n.x * inward * d * 0.5, y: p.y + f.n.y * inward * d * 0.5 }
    if (P.inSolid(out) && !P.inSolid(inn)) { hit++; spans.push([i / k * f.L, (i + 1) / k * f.L]) }
  }
  const cover = hit / k
  if (cover < 0.5) return null
  return { off: 0, slope: 0, pen: 'solid', w: 0, spans, segs: [], cover, L: f.L, class: 'wall face', why: 'the face of a solid fill beyond it: poché, a wall or column cut' }
}

/**
 * A band of hatching along the side (short strokes across it, packed between
 * two offsets, clear either side): the cut of a wall or bulkhead. Its face
 * toward the ceiling, as a line. DFW 310A draws its corridor walls only this
 * way: the estimator area ran 19% into them.
 */
export function hatchedBand(f: Frame, P: SheetLines, band: number, inward: number): (Group & { band: [number, number] }) | null {
  const L = f.L
  if (L < 24) return null
  const reach = band * 2
  const pts: Array<[number, number]> = []
  const end = { x: f.a.x + f.u.x * L, y: f.a.y + f.u.y * L }
  for (const s of segNearBox(P, [f.a, end], reach)) {
    const [v, l] = unit({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 })
    const k = penKind(s, P.pens)
    if (l > HATCH_STROKE || Math.abs(v.x * f.u.x + v.y * f.u.y) > cosd(20) || k === 'markup' || k === 'dashed') continue
    const m = Math.max(1, Math.ceil(l))
    for (let i = 0; i <= m; i++) {
      const [t, o] = local(f, { x: s.x1 + (s.x2 - s.x1) * i / m, y: s.y1 + (s.y2 - s.y1) * i / m })
      if (t >= 0 && t < L && Math.abs(o) <= reach) pts.push([t, o])
    }
  }
  if (pts.length < 20) return null
  const cell = 4, nt = Math.max(1, Math.floor(L / cell)), ppi = band / BAND_IN
  let best: { n: number; sl: number; hits: Map<number, Set<number>> } | null = null
  for (let k = -HATCH_ANG * 4; k <= HATCH_ANG * 4; k++) {
    const sl = Math.tan((k / 4) * Math.PI / 180)
    const hits = new Map<number, Set<number>>()
    for (const [t, o] of pts) {
      const key = Math.floor(o - sl * (t - L / 2))
      let s = hits.get(key)
      if (!s) { s = new Set(); hits.set(key, s) }
      s.add(Math.min(Math.floor(t / cell), nt - 1))
    }
    for (const ts of hits.values()) if (best === null || ts.size > best.n) best = { n: ts.size, sl, hits }
  }
  const { sl, hits } = best!
  const dense = [...hits].filter(([, ts]) => ts.size >= 0.6 * nt).map(([o]) => o).sort((x, y) => x - y)
  const runs: Array<[number, number]> = []
  for (const o of dense) { const r = runs[runs.length - 1]; if (r && o - r[1] <= 1) r[1] = o; else runs.push([o, o]) }
  for (const [o0, o1] of runs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))) {
    const wide = o1 + 1 - o0
    if (wide < 2 || wide > HATCH_MAX_IN * ppi) continue
    if ([o0 - 2, o1 + 2].some((o) => (hits.get(o)?.size ?? 0) >= 0.3 * nt)) continue
    const cells = new Map<number, number[]>()
    for (const [t, o] of pts) {
      const r = o - sl * (t - L / 2)
      if (r >= o0 - 0.5 && r <= o1 + 1.5) { const c = Math.floor(t / cell); const a = cells.get(c); if (a) a.push(o); else cells.set(c, [o]) }
    }
    if (cells.size < 0.6 * nt) continue
    const xs = [...cells.keys()].sort((x, y) => x - y)
    const ts = xs.map((c) => (c + 0.5) * cell)
    const ys = xs.map((c) => cells.get(c)!.reduce((a, b) => (b * inward > a * inward ? b : a)))
    const res = ys.map((y, i) => y - sl * (ts[i]! - L / 2))
    const sorted = [...res].sort((x, y) => x - y)
    const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2
    const keep = ts.map((t, i) => [t, ys[i]!, res[i]!] as const).filter(([, , r]) => Math.abs(r - med) < 1.5)
    const tm = keep.reduce((s, [t]) => s + t, 0) / keep.length, ym = keep.reduce((s, [, y]) => s + y, 0) / keep.length
    const vr = keep.reduce((s, [t]) => s + (t - tm) ** 2, 0) || 1
    const slope = keep.reduce((s, [t, y]) => s + (t - tm) * (y - ym), 0) / vr
    const off = ym + slope * (L / 2 - tm)
    if (Math.abs(off) > reach) continue
    const spans: Array<[number, number]> = []
    for (const c of xs) { const s = spans[spans.length - 1]; if (s && c * cell - s[1] <= cell) s[1] = (c + 1) * cell; else spans.push([c * cell, (c + 1) * cell]) }
    const cover = spans.reduce((s, [a, b]) => s + Math.min(b, L) - a, 0) / L
    return {
      off, slope, pen: 'hatch', w: 0, spans, segs: [], cover: Math.min(cover, 1), L, class: 'wall face', band: [o0, o1 + 1],
      why: `the face of a hatched band ${Math.round(wide / ppi)}" wide beyond it: a wall or bulkhead cut (a solid element)`,
    }
  }
  return null
}

/** Filled shapes from flat geometry: the fill-only strokes chained into rings (each path's outline comes in order). */
export function solidsFromFlat(segments: ArrayLike<number>, pens: ArrayLike<number>, page: { width: number; height: number }): Polygon[] {
  const out: Polygon[] = []
  let ring: Point[] = []
  const close = () => { if (ring.length >= 3) out.push(ring); ring = [] }
  for (let i = 0; i * 4 + 3 < segments.length; i++) {
    if (!((pens[i]! >>> 0) & (1 << 25))) { close(); continue }
    const a = { x: segments[i * 4]! * page.width, y: segments[i * 4 + 1]! * page.height }
    const b = { x: segments[i * 4 + 2]! * page.width, y: segments[i * 4 + 3]! * page.height }
    const last = ring[ring.length - 1]
    if (last && Math.hypot(last.x - a.x, last.y - a.y) > 1e-3) close()
    if (!ring.length) ring.push(a)
    ring.push(b)
    if (Math.hypot(b.x - ring[0]!.x, b.y - ring[0]!.y) < 1e-3) { ring.pop(); close() }
  }
  close()
  return out
}

function meets(g: Group, h: Group, tol: number): boolean {
  if (g === h) return true
  if (Math.abs(g.slope - h.slope) > 0.02) return false
  return Math.min(...h.spans.flatMap((sp) => sp.map((t) => Math.abs(across(h, t) - across(g, t))))) <= tol
}

function pieced(groups: Group[], L: number, tol: number): void {
  const bd = groups.filter((g) => g.class && BOUNDARY_CLASSES.includes(g.class) && g.spans.length)
  if (bd.some((g) => g.cover >= COVER_OK)) return
  const ends = bd.filter((g) => g.class === 'pattern ends')
  const top = ends.length ? ends.reduce((a, b) => ((b.ends ?? 0) > (a.ends ?? 0) || ((b.ends ?? 0) === (a.ends ?? 0) && b.cover > a.cover) ? b : a)) : null
  for (const g of bd) {
    if (top && !meets(g, top, tol)) continue
    const sp = bd.filter((h) => meets(g, h, tol)).flatMap((h) => h.spans).sort((x, y) => x[0] - y[0])
    if (!sp.length) continue
    const out: Array<[number, number]> = [[sp[0]![0], sp[0]![1]]]
    for (const [t0, t1] of sp.slice(1)) { const l = out[out.length - 1]!; if (t0 - l[1] <= JOIN) l[1] = Math.max(l[1], t1); else out.push([t0, t1]) }
    const c = L ? out.reduce((s, [x, y]) => s + y - x, 0) / L : 0
    if (c > g.cover) { g.cover = Math.min(c, 1); g.why = `${g.why} (with the pieces beside it)` }
  }
}

function gapsOf(g: Group, L: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let t = 0
  for (const [t0, t1] of [...g.spans].sort((x, y) => x[0] - y[0])) { if (t0 - t > JOIN) out.push([r1(t), r1(t0)]); t = Math.max(t, t1) }
  if (L - t > JOIN) out.push([r1(t), r1(L)])
  return out
}
const r1 = (x: number) => Math.round(x * 10) / 10

function limitLine(groups: Group[], reach: number): Group | null {
  const ok = groups.filter((g) => g.w >= LIMIT_W && g.spans.length >= 4 && g.cover >= COVER_PART && Math.abs(g.off) <= reach && g.pen !== 'wall')
  return ok.length ? ok.reduce((a, b) => (Math.abs(b.off) < Math.abs(a.off) ? b : a)) : null
}

const lineOf = (f: Frame, g: Group): [Point, Point] => [
  { x: f.a.x + f.n.x * across(g, 0), y: f.a.y + f.n.y * across(g, 0) },
  { x: f.a.x + f.n.x * across(g, f.L) + f.u.x * f.L, y: f.a.y + f.n.y * across(g, f.L) + f.u.y * f.L },
]
const asLine = (g: Group): SideLine => ({ class: g.class!, why: g.why!, offPt: r2(g.off), cover: r2(g.cover), pen: g.pen, w: g.w })

/** A side between two parts of the scope (in scope on both sides) is a joint, not an edge. */
function joint(a: Point, b: Point, P: SheetLines): boolean {
  const [u, L] = unit(a, b)
  if (L < 1e-6) return false
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d = 1.5
  return P.inScope({ x: m.x - u.y * d, y: m.y + u.x * d }) && P.inScope({ x: m.x + u.y * d, y: m.y - u.x * d })
}

/**
 * The evidence for one straight side a→b of `scope` (outline and cutouts).
 * `pointsPerInch` sets the band and tolerances at the sheet's scale; without
 * a scale they fall back to a 12 pt band.
 */
export function checkSide(a: Point, b: Point, scope: Polygon[], P: SheetLines, pointsPerInch: number | null): SideCheck {
  P.scope = scope
  P.ppi = pointsPerInch
  P.patternPen = scopePen(P)
  const band = pointsPerInch ? BAND_IN * pointsPerInch : 12
  if (joint(a, b, P)) {
    const why = 'between two areas of the scope: a joint, not a ceiling edge'
    return { verdict: 'verified', why, lines: [], line: [a, b], matched: { class: 'joint', why, offPt: 0, cover: 1, pen: '', w: 0, gaps: [] } }
  }
  const { groups, f } = linesAlong(a, b, P, band)
  const mid = { x: a.x + f.u.x * f.L / 2, y: a.y + f.u.y * f.L / 2 }
  const inward = P.inScope({ x: mid.x + f.n.x * 1.5, y: mid.y + f.n.y * 1.5 }) ? 1 : -1
  classify(groups, f, P, inward, f.L)
  let hb: Group | null = hatchedBand(f, P, band, inward)
  if (hb) groups.push(hb)
  const pf = pocheFace(f, P, band, inward)
  if (pf) groups.push(pf)
  if (pf && !hb) hb = pf
  pieced(groups, f.L, PIECE_IN * band / BAND_IN)
  const reach = Math.max(f.L, REACH_IN * band / BAND_IN)
  const ok = groups.filter((g) => g.class && BOUNDARY_CLASSES.includes(g.class) && Math.abs(g.off) <= reach)
  const rank = (g: Group): number[] => [g.cover >= COVER_OK ? 0 : 1, PRIORITY[g.class!]!, -(g.ends ?? 0), Math.abs(g.off)]
  let best = ok.length ? ok.reduce((x, y) => { const p = rank(x), q = rank(y); for (let i = 0; i < 4; i++) if (p[i] !== q[i]) return q[i]! < p[i]! ? y : x; return x }) : null
  const lines = groups.filter((g) => g.class !== 'fragment').sort((x, y) => Math.abs(x.off) - Math.abs(y.off)).slice(0, 12).map(asLine)
  if (!best) {
    const seen = groups.filter((g) => g.class !== 'fragment').sort((x, y) => y.cover - x.cover)
    const runs = seen.find((g) => g.class === 'pattern runs on' && g.cover >= COVER_PART)
    const lim = runs ? limitLine(groups, reach) : null
    if (lim) {
      const why = `limit line: a heavy dashed line (${lim.w} pt) where the ceiling carries on beyond: a match, phase or limit-of-work line`
      return { verdict: 'verified', why, beyond: 'continues', lines, line: lineOf(f, lim), matched: { class: 'limit line', why, offPt: r2(lim.off), cover: 1, pen: lim.pen, w: lim.w, gaps: [] } }
    }
    const why = runs ? `the ceiling's pattern runs on past this side (${runs.why!.split(':')[0]}): a match or phase line, or the scope stops mid-ceiling`
      : 'no architect line along this side is a ceiling boundary' + (seen.length ? ` (nearest: ${seen[0]!.class}, ${seen[0]!.why})` : ' (nothing drawn here)')
    return { verdict: 'none', why, lines }
  }
  const gaps = gapsOf(best, f.L), small = SMALL_GAP_IN * band / BAND_IN
  if (best.cover < COVER_OK && gaps.length && gaps.every(([t0, t1]) => t1 - t0 <= small)) best = { ...best, cover: 1, why: `${best.why}; its breaks are ${SMALL_GAP_IN}" or less` }
  const verdict: Verdict = best.cover >= COVER_OK ? 'verified' : best.cover >= COVER_PART ? 'partial' : 'none'
  return {
    verdict, why: `${best.class}: ${best.why}; ${Math.round(best.cover * 100)}% of the side`, lines, line: lineOf(f, best),
    matched: { ...asLine(best), gaps },
    ...(best.class === 'wall face' || (hb && Math.abs(hb.off - best.off) <= SOLID_IN * band / BAND_IN) ? { beyond: 'solid' as const } : {}),
  }
}

/** Every side of every ring of an area. */
export function checkSides(rings: Polygon[], P: SheetLines, pointsPerInch: number | null, minLen = 1): Array<SideCheck & { ring: number; side: number; a: Point; b: Point }> {
  const out: Array<SideCheck & { ring: number; side: number; a: Point; b: Point }> = []
  rings.forEach((r, ri) => r.forEach((a, i) => {
    const b = r[(i + 1) % r.length]!
    if (Math.hypot(b.x - a.x, b.y - a.y) > minLen) out.push({ ring: ri, side: i, a, b, ...checkSide(a, b, rings, P, pointsPerInch) })
  }))
  return out
}

/** Whether a stroke may be snapped to: not dashed, not a coloured mark-up, not the notes pen. Pattern lines are judged per side by checkSide. */
export function snappable(s: PenSeg, P: SheetLines): boolean {
  const k = penKind(s, P.pens)
  return k === 'wall' || k === 'ceiling' || k === 'thin'
}

/** Helper for callers holding flat normalized geometry with pens (viewer PageGeometry). */
export function penSegsFromFlat(segments: ArrayLike<number>, widths: ArrayLike<number>, pens: ArrayLike<number>, page: { width: number; height: number }): PenSeg[] {
  const out: PenSeg[] = []
  for (let i = 0; i * 4 + 3 < segments.length; i++) {
    const pen = pens[i]! >>> 0
    if (pen & (1 << 25)) continue                       // fill only: a solid, not a stroke (poché is its own check)
    out.push({ x1: segments[i * 4]! * page.width, y1: segments[i * 4 + 1]! * page.height, x2: segments[i * 4 + 2]! * page.width, y2: segments[i * 4 + 3]! * page.height,
      w: widths[i]!, dashed: (pen & (1 << 24)) !== 0, rgb: pen & 0xffffff })
  }
  return out
}

export { distSeg as distanceToStroke }
