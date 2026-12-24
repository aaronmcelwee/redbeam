/**
 * Members drawn as small closed boxes: wall fins or baffles seen end-on, 75 x
 * 130 mm at 150 mm on centre, are a row of rectangles in plan (issue #282).
 * Read line by line they are wrong twice: at 1:100 their sides are shorter
 * than the lines a pattern is read from, and at 1:50 a fin half as wide as
 * its spacing leaves gaps the same size as itself, so every face counted as a
 * member. Here the rectangles are found first and spaced centre to centre.
 *
 * Pure, in page points, y down.
 */
export interface PointLine { x1: number; y1: number; x2: number; y2: number }

interface Box {
  cx: number; cy: number
  /** Direction of the long side, degrees 0..180, and the two side lengths. */
  angle: number; long: number; short: number
  /** Its four sides, as positions in the lines given. */
  sides: number[]
}

export interface BoxMembers {
  /** Direction of the members' long sides, degrees 0..180. */
  angle: number
  /** Every box that belongs to the rows. */
  count: number
  rows: number
  /** Boxes side by side in a row, the most common count. */
  runs: number
  spacing: number
  /** Share of gaps within 5% of the spacing. */
  regularity: number
  /** Size of a box along its members' direction, and across the row. */
  long: number; short: number
  /** Size of a box measured along the row. */
  acrossRow: number
  extent: { x0: number; y0: number; x1: number; y1: number }
  /** The lines given that are sides of these boxes, by position. */
  sides: Set<number>
}

/** How far apart two drawn corners may be and still be the same corner. */
const JOIN = 0.3

const mid = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

const mostCommon = (xs: number[]): number => {
  const n = new Map<number, number>()
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0]
}

/** The closed rectangles among the lines: four sides that meet at square corners. */
function closedBoxes(lines: readonly PointLine[]): Box[] {
  const cell = (v: number) => Math.floor(v / JOIN)
  const ends = new Map<string, Array<{ line: number; end: 0 | 1 }>>()
  const endOf = (i: number, e: 0 | 1) => (e === 0 ? { x: lines[i]!.x1, y: lines[i]!.y1 } : { x: lines[i]!.x2, y: lines[i]!.y2 })
  lines.forEach((_, i) => {
    for (const end of [0, 1] as const) {
      const p = endOf(i, end)
      const key = `${cell(p.x)},${cell(p.y)}`
      const at = ends.get(key)
      if (at) at.push({ line: i, end }); else ends.set(key, [{ line: i, end }])
    }
  })
  const meeting = (p: { x: number; y: number }) => {
    const out: Array<{ line: number; end: 0 | 1 }> = []
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (const e of ends.get(`${cell(p.x) + ox},${cell(p.y) + oy}`) ?? []) {
          const q = endOf(e.line, e.end)
          if (Math.hypot(q.x - p.x, q.y - p.y) <= JOIN) out.push(e)
        }
      }
    }
    return out
  }
  /** A line leaving `p` as a vector from it. */
  const from = (e: { line: number; end: 0 | 1 }) => {
    const a = endOf(e.line, e.end), b = endOf(e.line, e.end === 0 ? 1 : 0)
    return { x: b.x - a.x, y: b.y - a.y, len: Math.hypot(b.x - a.x, b.y - a.y), far: b }
  }
  const boxes: Box[] = []
  const seen = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const a = endOf(i, 0), base = from({ line: i, end: 0 })
    if (base.len < 2 * JOIN) continue
    for (const s of meeting(a)) {
      if (s.line === i) continue
      const side = from(s)
      if (side.len < 2 * JOIN || Math.abs(base.x * side.x + base.y * side.y) > 0.05 * base.len * side.len) continue
      // The side opposite each: same vector, starting where the other one ends.
      const opposite = (start: { x: number; y: number }, v: { x: number; y: number }, not: number) => meeting(start).find((e) => {
        if (e.line === not) return false
        const w = from(e)
        return Math.hypot(w.x - v.x, w.y - v.y) <= 2 * JOIN
      })
      const side2 = opposite(base.far, side, i), base2 = opposite(side.far, base, s.line)
      if (side2 === undefined || base2 === undefined) continue
      const cx = a.x + (base.x + side.x) / 2, cy = a.y + (base.y + side.y) / 2
      const l = base.len >= side.len ? base : side
      const long = l.len, short = Math.min(base.len, side.len)
      const key = [-1, 0, 1].flatMap((ox) => [-1, 0, 1].map((oy) => `${cell(cx) + ox},${cell(cy) + oy},${Math.round(long)}`))
      if (key.some((k) => seen.has(k))) continue
      seen.add(key[4]!)
      boxes.push({ cx, cy, angle: ((((Math.atan2(l.y, l.x) * 180) / Math.PI) % 180) + 180) % 180, long, short, sides: [i, s.line, side2.line, base2.line] })
    }
  }
  return boxes
}

/** The largest set of like boxes standing in evenly spaced rows, or null. */
export function boxMembers(lines: readonly PointLine[]): BoxMembers | null {
  const boxes = closedBoxes(lines)
  if (boxes.length < 4) return null
  // Like boxes: the same two sizes, turned the same way.
  const kinds: Box[][] = []
  for (const b of boxes) {
    const kind = kinds.find((k) => {
      const f = k[0]!
      const same = (p: number, q: number) => Math.abs(p - q) <= Math.max(JOIN, 0.05 * p)
      const turn = Math.abs(f.angle - b.angle)
      // A square has no long side to compare.
      const square = f.long - f.short <= JOIN
      return same(f.long, b.long) && same(f.short, b.short) && (square ? Math.min(turn % 90, 90 - (turn % 90)) : Math.min(turn, 180 - turn)) <= 2
    })
    if (kind) kind.push(b); else kinds.push([b])
  }
  let best: BoxMembers | null = null
  for (const kind of kinds) {
    if (kind.length < 4) continue
    const { angle, long, short } = kind[0]!
    // A row runs across the members, or (fins laid flat to a wall) along them.
    for (const [turn, size, depth] of [[90, short, long], [0, long, short]] as const) {
      const a = ((angle + turn) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a)
      const at = kind.map((b) => ({ s: b.cx * ux + b.cy * uy, t: -b.cx * uy + b.cy * ux })).sort((p, q) => p.t - q.t)
      const rows: number[][] = []
      let rowAt = -Infinity
      for (const p of at) {
        if (p.t - rowAt > Math.max(JOIN, 0.1 * depth)) rows.push([])
        rows.at(-1)!.push(p.s)
        rowAt = p.t
      }
      const full = rows.filter((r) => r.length >= 4)
      if (full.length === 0) continue
      const gaps = full.flatMap((r) => { r.sort((p, q) => p - q); return r.slice(1).map((s, i) => s - r[i]!) })
      const spacing = mid(gaps)
      // Boxes that touch are tiles or panels, not members standing apart.
      if (spacing <= size * 1.05 + JOIN) continue
      const count = full.reduce((n, r) => n + r.length, 0)
      const regularity = gaps.filter((g) => Math.abs(g - spacing) <= Math.max(0.1, 0.05 * spacing)).length / gaps.length
      if (regularity < 0.8 || (best !== null && best.count >= count)) continue
      const hx = (long * Math.abs(Math.cos((angle * Math.PI) / 180)) + short * Math.abs(Math.sin((angle * Math.PI) / 180))) / 2
      const hy = (long * Math.abs(Math.sin((angle * Math.PI) / 180)) + short * Math.abs(Math.cos((angle * Math.PI) / 180))) / 2
      best = {
        angle, count, rows: full.length, runs: mostCommon(full.map((r) => r.length)), spacing, regularity, long, short, acrossRow: size,
        extent: {
          x0: Math.min(...kind.map((b) => b.cx)) - hx, x1: Math.max(...kind.map((b) => b.cx)) + hx,
          y0: Math.min(...kind.map((b) => b.cy)) - hy, y1: Math.max(...kind.map((b) => b.cy)) + hy,
        },
        sides: new Set(kind.flatMap((b) => b.sides)),
      }
    }
  }
  return best
}
