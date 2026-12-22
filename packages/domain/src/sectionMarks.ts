/**
 * Each edge of a ceiling tied to the section detail that governs it.
 *
 * Ported from the submittal pipeline's PDF gate (maxxit-submittals
 * pipeline/pdfgate: edges.py sides/locate/covered, callouts.py bubbles,
 * cut_of, notes, judge, own_sheet; details.py titles, boxes, kind, condition,
 * mentions). Offices draw a section mark differently, so nothing keys on one
 * symbol: the bubble is a detail number stacked over a sheet number (or
 * 3/A5.01 on one line); its cut is a filled flag or arrowhead near it, else a
 * straight run of one pen leaving the bubble that ends in a flag, else a heavy
 * or dashed run. A thin plain line that merely starts at the bubble (a grid
 * line, another leader) never is.
 *
 * Readings: a detail applies only where its cut crosses one of our edges
 * (crosses); a cut that stops short of an edge sits beside it (beside: shown,
 * never assumed); a cut inside the ceiling meeting no edge is a field detail
 * (field); the rest are elsewhere (away).
 *
 * Units: PDF points, y down. Words are {text, x0, y0, x1, y1}.
 */
import type { Point } from './geometry.js'
import type { SheetWord } from './boundary.js'

const SHEET = /^[A-Z]{1,3}[-.]?\d[\w.-]*$/
export const DETAIL_NUMBER = /^[A-Z]?\d{1,3}[A-Z]?$|^[A-Z]$/
const INLINE = /^([A-Z]?\d{1,3}[A-Z]?)\/([A-Z]{1,3}[-.]?\d[\w.-]*)$/
const NOTE: Record<string, 'sim' | 'typ'> = { SIM: 'sim', 'SIM.': 'sim', SIMILAR: 'sim', TYP: 'typ', 'TYP.': 'typ', TYPICAL: 'typ' }
const TURN = 35
const STRAIGHT = 8
/** Degrees: REDBEAM's TRIM_SMOOTH_DEGREES; the sides are cut as trim is. */
const SMOOTH = 20

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/* ---------- sides (edges.py) ---------- */

export interface Side { id: string; area: string; ring: number; k: number; pts: Point[]; len: number }

export function sidesOfRing(drawn: readonly Point[], smooth = SMOOTH): Point[][] {
  const ring: Point[] = []
  for (const p of drawn) if (!ring.length || dist(ring[ring.length - 1]!, p) > 0) ring.push(p)
  if (ring.length > 1 && dist(ring[0]!, ring[ring.length - 1]!) === 0) ring.pop()
  const n = ring.length
  if (n < 2) return []
  const corner = (i: number) => {
    const a = ring[(i - 1 + n) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!
    let t = (Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)) * 180) / Math.PI
    if (t > 180) t = 360 - t
    return t >= smooth
  }
  let start = -1
  for (let i = 0; i < n; i++) if (corner(i)) { start = i; break }
  if (start < 0) return [[...ring, ring[0]!]]
  const out: Point[][] = []
  let edge = [ring[start]!]
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n
    edge.push(ring[i]!)
    if (corner(i)) { out.push(edge); edge = [ring[i]!] }
  }
  return out
}

const pathLen = (pts: readonly Point[]) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i]!, p), 0)

/** Every side of every area, named area/ring/order like the pipeline: 'mk-123/0/2'. */
export function areaSides(areas: ReadonlyArray<{ id: string; rings: readonly (readonly Point[])[] }>): Side[] {
  const out: Side[] = []
  for (const a of areas) a.rings.forEach((r, ri) => sidesOfRing(r).forEach((s, k) => out.push({ id: `${a.id}/${ri}/${k}`, area: a.id, ring: ri, k, pts: s, len: Math.round(pathLen(s) * 100) / 100 })))
  return out
}

/** (distance along the side, distance off it) of the point on the side nearest p. */
export function locate(side: Side, p: Point): [number, number] {
  let best: [number, number] = [0, Infinity], run = 0
  for (let i = 1; i < side.pts.length; i++) {
    const a = side.pts[i - 1]!, b = side.pts[i]!, dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy
    const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2))
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
    if (d < best[1]) best = [run + t * Math.sqrt(L2), d]
    run += Math.sqrt(L2)
  }
  return best
}

/** Stretches of a side its marks leave uncovered: [from, to], under a point ignored. */
export function uncovered(side: Side, marks: ReadonlyArray<{ side: string; from: number; to: number }>): Array<[number, number]> {
  const spans = marks.filter((m) => m.side === side.id).map((m) => [Math.min(m.from, m.to), Math.max(m.from, m.to)] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const gaps: Array<[number, number]> = []
  let at = 0
  for (const [lo, hi] of spans) { if (lo - at > 1) gaps.push([at, lo]); at = Math.max(at, hi) }
  if (side.len - at > 1) gaps.push([at, side.len])
  return gaps
}

/* ---------- section marks (callouts.py) ---------- */

/** A5.13, A-962.00, AC5-1-0001-1S, A501: never a ceiling or light tag such as CL06 or F2B. */
export function sheetLike(t: string): boolean {
  return SHEET.test(t) && (t.includes('.') || t.includes('-') || /^[A-Z]{1,2}\d{3,}$/.test(t))
}

export interface Bubble { detail: string; sheet: string; ref: string; c: Point; r: number }

export function sectionBubbles(words: readonly SheetWord[]): Bubble[] {
  const out: Bubble[] = []
  const dets = words.filter((w) => DETAIL_NUMBER.test(w.text))
  for (const s of words) {
    const m = INLINE.exec(s.text)
    if (m) {
      const h = s.y1 - s.y0
      out.push({ detail: m[1]!, sheet: m[2]!, ref: `${m[2]}/${m[1]}`, c: { x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2 }, r: Math.max(s.x1 - s.x0, h) * 0.6 })
      continue
    }
    if (!sheetLike(s.text)) continue
    const sw = s.x1 - s.x0, sh = s.y1 - s.y0, cx = (s.x0 + s.x1) / 2, cy = (s.y0 + s.y1) / 2
    let best: SheetWord | null = null, bd = 1e9
    for (const d of dets) {
      const dh = d.y1 - d.y0, dx = (d.x0 + d.x1) / 2, dy = (d.y0 + d.y1) / 2
      if (!(0.5 * sh < dh && dh < 2.5 * sh)) continue
      if (Math.abs(dx - cx) < Math.max(sw, sh) * 0.75 && 0 < cy - dy && cy - dy < sh * 2.6) {
        const dd = Math.hypot(dx - cx, dy - cy)
        if (dd < bd) { best = d; bd = dd }
      }
    }
    if (best === null) continue
    out.push({ detail: best.text, sheet: s.text, ref: `${s.text}/${best.text}`, c: { x: cx, y: (best.y0 + s.y1) / 2 }, r: Math.max(sw * 0.6, (s.y1 - best.y0) * 0.65) })
  }
  return out
}

const angBetween = (u: Point, v: Point) => {
  const nu = Math.hypot(u.x, u.y), nv = Math.hypot(v.x, v.y)
  if (nu === 0 || nv === 0) return 180
  return (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (nu * nv)))) * 180) / Math.PI
}

export interface InkSeg { x1: number; y1: number; x2: number; y2: number; w: number; dashed: boolean }

/** The page's strokes and fills (each fill's box centre: a flag, an arrowhead), searchable by place. */
export class Ink {
  readonly segs: InkSeg[]
  private cells = new Map<string, number[]>()
  private static C = 24
  constructor(segs: readonly InkSeg[], readonly flags: readonly Point[]) {
    this.segs = segs.filter((s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0.4)
    this.segs.forEach((s, i) => {
      for (let x = Math.floor(Math.min(s.x1, s.x2) / Ink.C); x <= Math.floor(Math.max(s.x1, s.x2) / Ink.C); x++)
        for (let y = Math.floor(Math.min(s.y1, s.y2) / Ink.C); y <= Math.floor(Math.max(s.y1, s.y2) / Ink.C); y++) {
          const k = `${x},${y}`, l = this.cells.get(k); if (l) l.push(i); else this.cells.set(k, [i])
        }
    })
  }
  /** Strokes whose box meets the square of half-side rad around p (as the pipeline's STRtree query). */
  near(p: Point, rad: number): InkSeg[] {
    const seen = new Set<number>(), out: InkSeg[] = []
    for (let x = Math.floor((p.x - rad) / Ink.C); x <= Math.floor((p.x + rad) / Ink.C); x++)
      for (let y = Math.floor((p.y - rad) / Ink.C); y <= Math.floor((p.y + rad) / Ink.C); y++)
        for (const i of this.cells.get(`${x},${y}`) ?? []) {
          if (seen.has(i)) continue
          seen.add(i)
          const s = this.segs[i]!
          if (Math.max(s.x1, s.x2) >= p.x - rad && Math.min(s.x1, s.x2) <= p.x + rad && Math.max(s.y1, s.y2) >= p.y - rad && Math.min(s.y1, s.y2) <= p.y + rad) out.push(s)
        }
    return out
  }
  /** Follow strokes of one pen on from start in a direction, jumping dash gaps up to gap: the far end. */
  chain(start: Point, direction: Point, gap: number, pen: { w: number; dashed: boolean }, limit = 4000): Point {
    let end = start, run = 0
    for (let it = 0; it < 400; it++) {
      let best: [number, Point] | null = null
      for (const s of this.near(end, gap)) {
        if (s.dashed !== pen.dashed || Math.abs(s.w - pen.w) > 0.2 * Math.max(pen.w, 0.1)) continue
        for (const [p, q] of [[{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }], [{ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }]] as const) {
          if (dist(p, end) > gap) continue
          const v = { x: q.x - p.x, y: q.y - p.y }, L = Math.hypot(v.x, v.y)
          if (L < 0.4 || angBetween(v, direction) > STRAIGHT) continue
          const off = Math.abs((p.x - start.x) * direction.y - (p.y - start.y) * direction.x) / Math.hypot(direction.x, direction.y)
          if (off > 1.5) continue
          const ahead = (q.x - end.x) * direction.x + (q.y - end.y) * direction.y
          if (ahead <= 0.3) continue
          if (best === null || ahead > best[0]) best = [ahead, q]
        }
      }
      if (best === null) break
      run += dist(end, best[1]); end = best[1]
      if (run > limit) break
    }
    return end
  }
}

function segPointDist(a: Point, b: Point, p: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The cut of one bubble: from, to and how it was found, or null. */
export function cutOf(b: Bubble, ink: Ink): { from: Point; to: Point; how: 'flag' | 'line' | 'pen' } | null {
  const { c, r } = b
  const flagged: Array<[Point, Point]> = [], pens: Array<[Point, Point]> = []
  for (const s of ink.near(c, r * 2.2)) {
    for (const [p, q] of [[{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }], [{ x: s.x2, y: s.y2 }, { x: s.x1, y: s.y1 }]] as const) {
      const dp = dist(p, c), dq = dist(q, c)
      if (!(r * 0.7 < dp && dp < r * 2) || dq < dp + 0.3 * r) continue
      const v = { x: q.x - p.x, y: q.y - p.y }
      if (angBetween(v, { x: p.x - c.x, y: p.y - c.y }) > TURN) continue
      const end = ink.chain(p, v, Math.max(3 * r, 12), { w: s.w, dashed: s.dashed })
      if (dist(p, end) < r * 0.6) continue
      const on = ink.flags.filter((f) => segPointDist(p, end, f) < 3 && dist(f, p) > 1)
      const near = ink.flags.filter((f) => dist(f, end) < Math.max(0.5 * r, 6))
      if (on.length) flagged.push([p, on.reduce((x, y) => (dist(y, p) < dist(x, p) ? y : x))])
      else if (near.length) flagged.push([p, near.reduce((x, y) => (dist(y, end) < dist(x, end) ? y : x))])
      else if (s.dashed || s.w >= 1) pens.push([p, end])
    }
  }
  const near = ink.flags.filter((f) => 0.8 * r < dist(f, c) && dist(f, c) < 6 * r)
  if (near.length) {
    const f = near.reduce((x, y) => (dist(y, c) < dist(x, c) ? y : x))
    const d = { x: f.x - c.x, y: f.y - c.y }, L = Math.hypot(d.x, d.y)
    return { from: { x: c.x + (d.x / L) * r, y: c.y + (d.y / L) * r }, to: f, how: 'flag' }
  }
  const longest = (l: Array<[Point, Point]>) => l.reduce((x, y) => (dist(y[0], y[1]) > dist(x[0], x[1]) ? y : x))
  if (flagged.length) { const [p, e] = longest(flagged); return { from: p, to: e, how: 'line' } }
  if (pens.length) { const [p, e] = longest(pens); return { from: p, to: e, how: 'pen' } }
  return null
}

export function markNotes(b: Bubble, words: readonly SheetWord[]): Array<'sim' | 'typ'> {
  const out = new Set<'sim' | 'typ'>()
  for (const w of words) {
    const k = NOTE[w.text.toUpperCase()]
    if (k && Math.hypot((w.x0 + w.x1) / 2 - b.c.x, (w.y0 + w.y1) / 2 - b.c.y) < 2.4 * b.r) out.add(k)
  }
  return [...out].sort()
}

export type AreaRings = ReadonlyArray<readonly (readonly Point[])[]>   // areas, each outer ring then holes

function inRing(p: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
const inScope = (p: Point, scope: AreaRings) => scope.some((rings) => rings.length > 0 && inRing(p, rings[0]!) && !rings.slice(1).some((h) => inRing(p, h)))

function crossing(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y }, den = r.x * s.y - r.y * s.x
  if (Math.abs(den) < 1e-12) return null
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + t * r.x, y: a.y + t * r.y } : null
}

export interface Hit { side: string; at: number; pt: Point }

/** 'crosses' with the hits on our sides, 'field', 'beside' or 'away'. */
export function judge(cut: [Point, Point], scope: AreaRings, sides: readonly Side[], r: number): { judged: 'crosses' | 'field' | 'beside' | 'away'; hits: Hit[] } {
  const [a, b] = cut, L = dist(a, b) || 1
  const e = { x: b.x + ((b.x - a.x) / L) * 4, y: b.y + ((b.y - a.y) / L) * 4 }   // a flag sits on the cut; reach just past it
  const pts: Point[] = []
  for (const rings of scope) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const x = crossing(a, e, ring[i]!, ring[(i + 1) % ring.length]!)
    if (x && !pts.some((q) => dist(q, x) < 1e-6)) pts.push(x)
  }
  pts.sort((p, q) => dist(a, p) - dist(a, q))
  const hits: Hit[] = []
  for (const p of pts) {
    let best: [[number, number], Side] | null = null
    for (const s of sides) { const l = locate(s, p); if (best === null || l[1] < best[0][1]) best = [l, s] }
    if (best && best[0][1] < 2) hits.push({ side: best[1].id, at: Math.round(best[0][0] * 100) / 100, pt: { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 } })
  }
  if (hits.length) return { judged: 'crosses', hits }
  if (inScope(a, scope) && inScope(e, scope)) return { judged: 'field', hits }
  let d = Infinity
  for (const rings of scope) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = ring[(i + 1) % ring.length]!
    d = Math.min(d, segPointDist(a, e, p), segPointDist(a, e, q), segPointDist(p, q, a), segPointDist(p, q, e))
  }
  if (inScope(a, scope) || inScope(e, scope)) d = 0
  return { judged: d < Math.max(2.5 * r, 30) ? 'beside' : 'away', hits }
}

/** The page's own sheet number: the largest sheet-like word in the bottom right (the title block). */
export function ownSheet(words: readonly SheetWord[], size: { width: number; height: number }): string | null {
  const c = words.filter((x) => sheetLike(x.text) && x.x0 > size.width * 0.6 && x.y0 > size.height * 0.6)
  return c.length ? c.reduce((a, b) => (b.y1 - b.y0 > a.y1 - a.y0 ? b : a)).text : null
}

export interface SectionMark {
  id: string; ref: string; detail: string; sheet: string; at: Point; r: number; notes: Array<'sim' | 'typ'>
  cut: [Point, Point] | null; how: 'flag' | 'line' | 'pen' | null; judged: 'crosses' | 'field' | 'beside' | 'away' | 'no cut'; hits: Hit[]
}

/** Every section mark on the page, judged against the scope and its sides. `own` is the page's sheet number, if known. */
export function sectionMarks(words: readonly SheetWord[], ink: Ink, scope: AreaRings, sides: readonly Side[], own: string | null): SectionMark[] {
  let bs = sectionBubbles(words)
  if (own) bs = bs.filter((b) => b.sheet[0] === own[0])
  return bs.map((b, i) => {
    const cut = cutOf(b, ink)
    const base = { id: `C${i + 1}`, ref: b.ref, detail: b.detail, sheet: b.sheet, at: b.c, r: Math.round(b.r * 100) / 100, notes: markNotes(b, words) }
    if (cut === null) return { ...base, cut: null, how: null, judged: 'no cut' as const, hits: [] }
    const j = judge([b.c, cut.to], scope, sides, b.r)   // from the bubble's centre: a bubble set inside the ceiling is on the cut's side
    return { ...base, cut: [cut.from, cut.to] as [Point, Point], how: cut.how, ...j }
  })
}

/* ---------- details on their own sheets (details.py) ---------- */

const SCALE = /^(SCALE:?|\d+(\/\d+)?"|=|1'-0"|NTS|N\.T\.S\.?)$/i
const OURS = ['METAL PANEL', 'PERFORATED PANEL', 'PERF PANEL', 'MICRO PERF', 'PANEL CEILING', 'SPECIALTY CEILING', 'LINEAR METAL', 'PLANK CEILING', '09 54', '095400', '09 51 33', '095133', 'PANEL:FORM', 'PANEL: FORM', 'LINE:FORM', 'LINE: FORM', 'AERO:FORM', 'AERO: FORM']
const SECTION = /\b(BUILDING|WALL|STAIR|LONGITUDINAL|CROSS)\s+SECTION/i
const ELEVATION = /\bELEVATION/i
const WALL = /\b(WALL|PARTITION|GYP|MULLION|GLAZING|CURTAIN)\b/i
const OPEN = /\b(FLOATING|FREE|TRANSITION|SOFFIT|BULKHEAD|END|EDGE|OPENING|STEP|COVE|TROUGH|REVEAL)\b/i
const NOT_OURS = /ACOUSTICAL (PANEL CEILING|CEILING PANEL)|ACOUSTICAL TILE/gi

export interface DetailTitle { number: string; title: string; scale: string | null; at: [number, number, number, number]; h: number; right: number; box?: [number, number, number, number] }

const hOf = (w: SheetWord) => w.y1 - w.y0
const r1 = (v: number) => Math.round(v * 10) / 10

/** Each detail title on a page: its number large, the title words to its right, the scale after. */
export function detailTitles(words: readonly SheetWord[]): DetailTitle[] {
  if (!words.length) return []
  const hs = words.map(hOf).sort((a, b) => a - b), mid = hs.length >> 1
  const med = hs.length % 2 ? hs[mid]! : (hs[mid - 1]! + hs[mid]!) / 2
  const nums = words.filter((w) => DETAIL_NUMBER.test(w.text) && hOf(w) >= 1.8 * med)
  const out: DetailTitle[] = []
  for (const n of words) {
    const h = hOf(n)
    if (!DETAIL_NUMBER.test(n.text) || h < 1.8 * med) continue
    const right = words.filter((w) => w !== n && 0 <= w.x0 - n.x1 && w.x0 - n.x1 < 40 * h && n.y0 - 0.6 * h < (w.y0 + w.y1) / 2 && (w.y0 + w.y1) / 2 < n.y1 + 0.6 * h)
    if (!right.length) continue
    // The title starts at a word within reach of the number. The leftmost is tried first, the upper of two that line up:
    // a number centred on its title and scale lines has "SCALE:" starting level with the title, or a hair to its left.
    const reach = right.filter((w) => w.x0 - n.x1 <= 3 * h)
    const left = Math.min(...reach.map((w) => w.x0))
    const starts = reach.sort((a, b) => Number(a.x0 - left > 0.5 * h) - Number(b.x0 - left > 0.5 * h) || a.y0 - b.y0 || a.x0 - b.x0)
    let first: SheetWord | null = null, ws: string[] = [], th = 0, x = 0
    for (const f of starts) {
      th = hOf(f)
      if (th < 1.15 * med || th > 0.9 * h || SCALE.test(f.text) || (DETAIL_NUMBER.test(f.text) && th > 1.5 * h * 0.8)) continue
      const line = right.filter((w) => w.x0 >= f.x0 && Math.abs(hOf(w) - th) < 0.15 * th && Math.abs(w.y0 - f.y0) < 0.5 * th).sort((a, b) => a.x0 - b.x0)
      ws = []; x = f.x0
      for (const w of line) {
        if (w.x0 - x > 4 * th || SCALE.test(w.text) || (DETAIL_NUMBER.test(w.text) && hOf(w) > 1.3 * th)) break
        if (nums.some((m) => m !== n && x - 0.5 * th <= m.x0 && m.x0 <= w.x0 && m.y0 < w.y1 && w.y0 < m.y1)) break
        ws.push(w.text); x = w.x1
      }
      if (ws.filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 3).length >= 2) { first = f; break }
    }
    if (first === null) continue
    const from = first
    const nxt = words.filter((w) => Math.abs(hOf(w) - th) < 0.15 * th && 0 < w.y0 - from.y1 && w.y0 - from.y1 < 0.6 * th && from.x0 - th < w.x0 && w.x0 < x && !SCALE.test(w.text)).sort((a, b) => a.x0 - b.x0)
    const title = [...ws, ...nxt.map((w) => w.text)].join(' ').replace(/^[\s-]+|[\s-]+$/g, '')
    const sc = [...words].sort((a, b) => a.x0 - b.x0).filter((w) => n.x1 < w.x0 && w.x0 < x + 2 * th && 0 < w.y0 - n.y0 && w.y0 - n.y0 < 2.5 * h && SCALE.test(w.text)).map((w) => w.text)
    out.push({ number: n.text, title, scale: sc.join(' ') || null, at: [r1(n.x0), r1(n.y0), r1(n.x1), r1(n.y1)], h: r1(h), right: x })
  }
  return out
}

/** Each title's view box: up from its title to the title above, across to the title to its right. */
export function detailBoxes(ts: DetailTitle[], size: { width: number; height: number }): DetailTitle[] {
  const m = 0.03 * Math.min(size.width, size.height)
  for (const t of ts) {
    const [x0, ty0, , ty1] = t.at
    const x1 = Math.min(...ts.filter((u) => u !== t && u.at[0] > Math.max(t.right, x0 + 2 * t.h) && Math.abs(u.at[1] - ty0) < 6 * t.h).map((u) => u.at[0]), size.width - m)
    const y0 = Math.max(...ts.filter((u) => u !== t && u.at[3] < ty0 - t.h && u.at[0] < x1 && u.right > x0).map((u) => u.at[3] + u.h), m)
    t.box = [r1(x0 - 0.5 * t.h), r1(y0), r1(x1 - 0.5 * t.h), r1(ty1 + 2.5 * t.h)]
  }
  return ts
}

export function detailKind(title: string): 'section' | 'elevation' | 'detail' {
  if (SECTION.test(title)) return 'section'
  if (ELEVATION.test(title) && !/\bDETAIL\b/i.test(title)) return 'elevation'
  return 'detail'
}

/** 'wall' or 'open' from the title's words, or null: a guess for a person to confirm. */
export function detailCondition(title: string): 'wall' | 'open' | null {
  const w = WALL.test(title), o = OPEN.test(title)
  return w && !o ? 'wall' : o && !w ? 'open' : null
}

/** The scope's names and our product words inside a detail; an acoustical (lay-in) panel ceiling is another trade's. */
export function detailMentions(text: string, names: readonly string[] = []): string[] {
  const t = text.replace(/\s+/g, ' ').toUpperCase().replace(NOT_OURS, ' ')
  return [...names, ...OURS].filter((k) => k && t.includes(k.toUpperCase()))
}

export interface FoundDetail {
  ref: string; detail: string; sheet: string; found: boolean; why?: string; page?: number
  title?: string; scale?: string | null; box?: [number, number, number, number]; kind?: 'section' | 'elevation' | 'detail'
  mentions?: string[]; ours?: boolean; condition?: 'wall' | 'open' | null; drawnFor?: string[]
}

/** One detail read on its own sheet's words. */
export function readDetail(ref: string, detail: string, sheet: string, page: number, words: readonly SheetWord[], size: { width: number; height: number }, names: readonly string[] = []): FoundDetail {
  const t = detailBoxes(detailTitles(words), size).find((x) => x.number.replace(/^0+/, '') === detail.replace(/^0+/, ''))
  if (!t) return { ref, detail, sheet, page, found: false, why: `no detail ${detail} title on ${sheet}` }
  const b = t.box!
  const inside = words.filter((w) => b[0] <= w.x0 && w.x1 <= b[2] && b[1] <= w.y0 && w.y1 <= b[3]).map((w) => w.text).join(' ')
  const kind = detailKind(t.title), said = detailMentions(inside, names)
  return {
    ref, detail, sheet, page, found: true, title: t.title, scale: t.scale, box: b, kind, mentions: said,
    ours: kind === 'detail' && said.length > 0, condition: detailCondition(t.title),
    drawnFor: [...t.title.matchAll(/\(([A-Z]{1,4}-?\d{1,3}[A-Z]?)\)/g)].map((m) => m[1]!),
  }
}

/* ---------- edge marks (gate.propose, suggest, confirm) ---------- */

/** A stretch of one side with the detail that governs it. A person's confirmed mark is never moved. */
export interface EdgeMark {
  id: string; side: string; sideLen: number; from: number; to: number
  detail: string | null; state: 'proposed' | 'confirmed'; source: 'cut' | 'like' | 'person'
  marks?: string[]; note?: string; condition?: 'wall' | 'open'
}
export interface LikeSuggestion { sides: string[]; detail: string; why: string; condition?: 'wall' | 'open' }

const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * Proposals again from the section marks and the like-condition suggestions,
 * around what a person confirmed: consecutive cuts of one detail along a side
 * are one run, split halfway to the next detail's cut. Only details that
 * govern (found, a detail rather than a section or elevation, not set aside)
 * propose anything.
 */
export function proposeEdges(sides: readonly Side[], marks: readonly SectionMark[], governs: (ref: string) => boolean, edges: readonly EdgeMark[], suggested: readonly LikeSuggestion[] = []): EdgeMark[] {
  const sd = new Map(sides.map((s) => [s.id, s]))
  const kept: EdgeMark[] = []
  for (const e of edges) {
    if (e.state !== 'confirmed') continue
    const s = sd.get(e.side)
    if (!s) continue
    if (Math.abs(s.len - e.sideLen) >= 1) {             // the side moved onto the architect's line: the mark goes with it
      const k = e.sideLen ? s.len / e.sideLen : 1
      kept.push({ ...e, sideLen: s.len, from: r2(e.from * k), to: r2(e.to * k) })
    } else kept.push(e)
  }
  const out = [...kept]
  let n = Math.max(0, ...edges.map((e) => Number(/^e(\d+)$/.exec(e.id)?.[1] ?? 0)))
  const add = (side: Side, a: number, b: number, kw: Omit<EdgeMark, 'id' | 'side' | 'sideLen' | 'from' | 'to' | 'state'>) => {
    for (const [lo0, hi0] of uncovered(side, kept)) {
      const lo = Math.max(lo0, a), hi = Math.min(hi0, b)
      if (hi - lo > 1) out.push({ id: `e${++n}`, side: side.id, sideLen: side.len, from: r2(lo), to: r2(hi), state: 'proposed', ...kw })
    }
  }
  const by = new Map<string, Array<[number, string, string]>>()
  for (const c of marks) {
    if (c.judged !== 'crosses' || !governs(c.ref)) continue
    for (const h of c.hits) { const l = by.get(h.side); if (l) l.push([h.at, c.ref, c.id]); else by.set(h.side, [[h.at, c.ref, c.id]]) }
  }
  for (const [sid, hs] of by) {
    const s = sd.get(sid)!
    hs.sort((p, q) => p[0] - q[0] || (p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0) || (p[2] < q[2] ? -1 : 1))
    const runs: Array<[number, string, string[], number]> = []
    for (const [at, ref, cid] of hs) {
      const last = runs[runs.length - 1]
      if (last && last[1] === ref) { last[2].push(cid); last[3] = at } else runs.push([at, ref, [cid], at])
    }
    const cuts = [0, ...runs.slice(0, -1).map((r, i) => (r[3] + runs[i + 1]![0]) / 2), s.len]
    runs.forEach(([, ref, cids], i) => add(s, cuts[i]!, cuts[i + 1]!, { detail: ref, source: 'cut', marks: cids }))
  }
  for (const g of suggested) for (const sid of g.sides) {
    const s = sd.get(sid)
    if (s && !by.has(sid)) add(s, 0, s.len, { detail: g.detail, source: 'like', note: g.why, ...(g.condition ? { condition: g.condition } : {}) })
  }
  return out
}
