/**
 * The sheet's scale, checked against what the architect drew.
 *
 * Ported from the submittal pipeline (maxxit-submittals pipeline/pdfplan.py:
 * the grid bubble ring finder in read(), checked_pairs, grid_scale,
 * tile_scale). Two independent checks of an estimator's calibration:
 *
 * - Grid dimensions: the number the architect wrote between two neighbouring
 *   grid bubbles, over their distance on the sheet. Two pairs or more that
 *   agree within 1% are the architect's own scale. Cleveland Clinic A04.12 was
 *   calibrated 16.68 mm = 1500 mm, so 1:90 on a 1:75 plot and every length 20%
 *   long.
 * - The tile grid drawn in the ceilings: a 2' tile drawn 24.45" apart at the
 *   sheet's scale (Metcon A-121, a reduced print) says the scale is 1.9% off.
 *
 * Units: PDF points; scales in inches per point.
 */
import { pointInPolygon, type Point, type Polygon } from './geometry.js'
import type { PenSeg, SheetWord } from './boundary.js'

/** pt: a grid bubble's diameter on the sheet. */
const BUBBLE: [number, number] = [14, 60]
const GRID_LABEL = /^(\d{1,3}(\.\d)?|[A-Z]{1,2}(\.\d)?)$/
const DIM_MM = /^\d{3,6}$/
const DIM_FT = /^(\d{1,3})\s*['’]\s*-?\s*(\d{1,2})(?:\s+(\d)\/(\d{1,2}))?\s*["”]?$/
/** The sheet's scale this far off the architect's grid dimensions is wrong, not rounding. */
export const SCALE_TOL = 0.03
/** The tile a drawn ceiling grid is set out in (2' x 2', 2' x 4'), inches. */
const TILE_IN = [24, 48]
/** A drawn tile grid this far off a tile size at the sheet's scale says the scale is off. */
const TILE_TOL: [number, number] = [0.01, 0.05]

export interface GridBubble { label: string; axis: 'x' | 'y'; x: number; y: number }

/** A grid dimension the architect wrote, in inches, or null. */
export function dimInches(text: string): number | null {
  const t = text.trim()
  if (DIM_MM.test(t)) return Number(t) / 25.4
  const m = DIM_FT.exec(t)
  return m ? Number(m[1]) * 12 + Number(m[2]) + (m[3] ? Number(m[3]) / Number(m[4]) : 0) : null
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Grid bubbles: a short label (A, 3, C.1) at the centre of a ring of a
 * bubble's size. Plotters often draw the ring as many short chords, so the
 * ring is found from the chord ends around the label, not from one closed path.
 * The axis comes from the bubbles beside it: a row of bubbles across the top
 * or bottom marks lines that run up the sheet ('x': placed by x).
 */
export function gridBubbles(segs: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>, words: readonly SheetWord[]): GridBubble[] {
  const C = BUBBLE[1], cells = new Map<string, Point[]>()
  for (const s of segs) {
    if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) >= 0.4 * C) continue
    const k = `${Math.floor(s.x1 / C)},${Math.floor(s.y1 / C)}`
    const l = cells.get(k); const p = { x: s.x1, y: s.y1 }
    if (l) l.push(p); else cells.set(k, [p])
  }
  const ring = (cx: number, cy: number): Point | null => {
    const near: Point[] = []
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const p of cells.get(`${Math.floor(cx / C) + i},${Math.floor(cy / C) + j}`) ?? []) if (Math.hypot(p.x - cx, p.y - cy) <= 0.6 * C) near.push(p)
    let mx = cx, my = cy, on: Point[] = [], r = 0
    for (let it = 0; it < 3; it++) {
      const ds = near.map((p) => [Math.hypot(p.x - mx, p.y - my), p] as const).filter(([d]) => BUBBLE[0] / 2 <= d && d <= BUBBLE[1] / 2)
      if (ds.length < 12) return null
      const srt = ds.map(([d]) => d).sort((a, b) => a - b)
      const count = (d0: number) => lowerBound(srt, d0 + 0.1 * d0) - upperBound(srt, d0 - 0.1 * d0)
      r = ds.reduce((best, [d]) => (count(d) > count(best) ? d : best), ds[0]![0])
      on = ds.filter(([d]) => Math.abs(d - r) < 0.1 * r).map(([, p]) => p)
      mx = on.reduce((s, p) => s + p.x, 0) / on.length; my = on.reduce((s, p) => s + p.y, 0) / on.length
    }
    const sectors = new Set(on.map((p) => Math.floor((Math.atan2(p.y - my, p.x - mx) + Math.PI) / (Math.PI / 6))))
    return on.length >= 12 && sectors.size >= 10 && Math.hypot(mx - cx, my - cy) < 0.45 * r ? { x: mx, y: my } : null
  }
  const found: Array<{ label: string; at: Point }> = []
  for (const w of words) {
    const s = w.text.trim()
    if (!GRID_LABEL.test(s)) continue
    const c = ring((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2)
    if (c) found.push({ label: s, at: c })
  }
  const out: GridBubble[] = []
  for (const g of found) {
    const row = found.filter((o) => o !== g && Math.abs(o.at.y - g.at.y) < 30).length
    const col = found.filter((o) => o !== g && Math.abs(o.at.x - g.at.x) < 30).length
    if (row !== col) out.push({ label: g.label, axis: row > col ? 'x' : 'y', x: g.at.x, y: g.at.y })
  }
  return out
}

function lowerBound(a: number[], v: number) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! < v) lo = m + 1; else hi = m } return lo }
function upperBound(a: number[], v: number) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! <= v) lo = m + 1; else hi = m } return lo }

export interface GridPair {
  a: string; b: string; written: string; inchesPerPoint: number
  /** The way the dimension runs on the page: 'x' across it, 'y' up it. */
  axis?: 'x' | 'y'
}

/**
 * Each pair of neighbouring grid bubbles with the dimension the architect wrote
 * between them, on the bubbles' side of the plan.
 *
 * A grid line has one bubble at each end, never two along the same row, so a
 * label drawn twice in one row is a tag in a ring of a bubble's size (a window
 * or wall type, #286: 04-04 and 02-02 gave 1" = 6'-10" and 7'-7") and none of
 * that label's bubbles in the row are paired.
 */
export function checkedPairs(grids: readonly GridBubble[], words: readonly SheetWord[]): GridPair[] {
  const out: GridPair[] = []
  for (const ax of ['x', 'y'] as const) {
    const rows = new Map<number, GridBubble[]>()
    for (const g of grids) {
      if (g.axis !== ax) continue
      const k = Math.round((ax === 'x' ? g.y : g.x) / 60)
      const l = rows.get(k); if (l) l.push(g); else rows.set(k, [g])
    }
    for (const all of rows.values()) {
      const n = new Map<string, number>()
      for (const g of all) n.set(g.label, (n.get(g.label) ?? 0) + 1)
      const row = all.filter((g) => n.get(g.label) === 1)
      row.sort((p, q) => (ax === 'x' ? p.x - q.x : p.y - q.y))
      for (let i = 0; i + 1 < row.length; i++) {
        const a = row[i]!, b = row[i + 1]!
        const pa = ax === 'x' ? a.x : a.y, pb = ax === 'x' ? b.x : b.y, gap = pb - pa, across = ax === 'x' ? a.y : a.x
        if (gap < 20) continue
        for (const t of words) {
          const v = dimInches(t.text)
          if (!v) continue
          const cx = (t.x0 + t.x1) / 2, cy = (t.y0 + t.y1) / 2
          const [along, off] = ax === 'x' ? [cx, cy] : [cy, cx]
          if (Math.abs(along - (pa + pb) / 2) < 0.1 * gap && Math.abs(off - across) < 200) out.push({ a: a.label, b: b.label, written: t.text.trim(), inchesPerPoint: v / gap, axis: ax })
        }
      }
    }
  }
  return out
}

/**
 * Inches per point from the architect's grid dimensions, when two or more agree
 * within 1%, else null.
 *
 * The largest group that agrees, not the median's neighbours: every short
 * number between two bubbles is a candidate (room numbers, door tags, spot
 * levels), and on a metric set most of them are noise. #283: a 1:100 A0 plan
 * paired its bubbles with 370, 465 and 103 as well as the 7000 / 3000 / 1850
 * grid strings, the median landed on noise and the real scale was never
 * reported. A tie goes to the group nearest the median, which is the old
 * answer whenever the numbers are clean.
 */
export function gridScale(pairs: readonly GridPair[]): { inchesPerPoint: number; pairs: number } | null {
  const ks = pairs.map((p) => p.inchesPerPoint).sort((a, b) => a - b)
  if (ks.length < 2) return null
  const mid = ks[Math.floor(ks.length / 2)]!
  let best: number[] = [], bestAt = 0
  for (const k of ks) {
    const agree = ks.filter((x) => Math.abs(x / k - 1) < 0.01)
    if (agree.length > best.length || (agree.length === best.length && Math.abs(k / mid - 1) < Math.abs(bestAt / mid - 1))) { best = agree; bestAt = k }
  }
  return best.length >= 2 ? { inchesPerPoint: best.reduce((s, k) => s + k, 0) / best.length, pairs: best.length } : null
}

/** Written dimensions round to 1/2" or 5 mm, well under this over a bay; a real stretch is past it. */
const STRETCH_MIN = 0.005
/** Past this the two ways are not one plan printed out of proportion: one of them is noise. */
const STRETCH_MAX = 0.05

/**
 * The scale across the page and the scale up it, when the grid dimensions say
 * they differ, else null.
 *
 * A PDF printed "fit to page" can be stretched one way (#211: 0.8% between the
 * two, which walked a 13 1/2" baffle layout 7" off the drawn members over 63').
 * One scale per sheet cannot be right both ways there, and the average hides
 * it. Each way needs its own agreeing pair of dimensions, so one misread
 * number never reports a stretch.
 */
export function stretchedScale(pairs: readonly GridPair[]): { x: number; y: number; percent: number } | null {
  const x = gridScale(pairs.filter((p) => p.axis === 'x')), y = gridScale(pairs.filter((p) => p.axis === 'y'))
  if (x === null || y === null) return null
  const off = Math.abs(x.inchesPerPoint / y.inchesPerPoint - 1)
  if (off < STRETCH_MIN || off > STRETCH_MAX) return null
  return { x: x.inchesPerPoint, y: y.inchesPerPoint, percent: Math.round(off * 10000) / 100 }
}

function touches(a: Point, b: Point, regions: readonly Polygon[]): boolean {
  for (let k = 1; k < 10; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / 10, y: a.y + ((b.y - a.y) * k) / 10 }
    if (regions.some((r) => pointInPolygon(p, r))) return true
  }
  return false
}

/**
 * Inches per point from the tile grid the architect drew over the ceilings,
 * with how many gaps agree, or null. The gap from each tile line to the next
 * parallel one beside it, in the ceiling pen inside the regions: the most
 * common gap must hold a third of them and sit 1% to 5% off one tile size.
 * `scale` is the sheet's scale in inches per point.
 */
export function tileScale(segs: readonly PenSeg[], ceilingPen: number, regions: readonly Polygon[], scale: number): { inchesPerPoint: number; gaps: number; tileInches: number } | null {
  const fam: Array<Array<[number, number, number]>> = [[], []]
  for (const s of segs) {
    if (s.dashed || Math.max((s.rgb >> 16) & 255, (s.rgb >> 8) & 255, s.rgb & 255) >= 40 || Math.abs(s.w - ceilingPen) >= 0.02) continue
    const a = { x: s.x1, y: s.y1 }, b = { x: s.x2, y: s.y2 }
    if (dist(a, b) * scale < 48) continue                         // a tile line runs past two tiles: not a light's or a symbol's side
    const ax = Math.abs(a.y - b.y) < 0.05 ? 0 : Math.abs(a.x - b.x) < 0.05 ? 1 : null
    if (ax === null || !touches(a, b, regions)) continue
    const at = ax === 0 ? a.y : a.x
    const [lo, hi] = ax === 0 ? [Math.min(a.x, b.x), Math.max(a.x, b.x)] : [Math.min(a.y, b.y), Math.max(a.y, b.y)]
    fam[ax]!.push([at, lo, hi])
  }
  const gaps: number[] = []
  for (const f of fam) {
    const ls = f.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2])
    ls.forEach(([at, lo, hi], i) => {
      for (const [at2, lo2, hi2] of ls.slice(i + 1)) {
        if (at2 - at > 60 / scale) break                            // beyond 5': not the next tile line
        if ((at2 - at) * scale < 6) continue                        // the same joint drawn twice, a light's double outline
        if (Math.min(hi, hi2) - Math.max(lo, lo2) >= 0.5 * Math.min(hi - lo, hi2 - lo2)) { gaps.push(at2 - at); break }
      }
    })
  }
  if (gaps.length < 20) return null
  const hist = new Map<number, number>()
  const tenth = (v: number) => Math.round(v * 10) / 10
  for (const g of gaps) hist.set(tenth(g * scale), (hist.get(tenth(g * scale)) ?? 0) + 1)
  const around = (v: number) => [-1, 0, 1].reduce((s, d) => s + (hist.get(tenth(v + d / 10)) ?? 0), 0)
  const peak = [...hist.keys()].reduce((best, v) => (around(v) > around(best) ? v : best))
  const on = gaps.filter((g) => Math.abs(g * scale - peak) <= 0.025 * peak)
  if (on.length < Math.max(20, gaps.length / 3)) return null
  const pt = on.reduce((s, g) => s + g, 0) / on.length
  for (const t of TILE_IN) {
    const off = Math.abs((pt * scale) / t - 1)
    if (TILE_TOL[0] < off && off <= TILE_TOL[1]) return { inchesPerPoint: t / pt, gaps: on.length, tileInches: t }
  }
  return null
}
