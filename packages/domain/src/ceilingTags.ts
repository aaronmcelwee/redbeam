/**
 * Each area sits on its own tag, and each tag has an area.
 *
 * Ported from the submittal's markup gate (maxxit-submittals
 * pipeline/pdfgate/gate.py _ceiling_tags, tag_check). An architect's ceiling
 * tag is a code drawn with a height just below or above it (CL05 over 9' - 6"),
 * which tells it from a light's or a door's mark. AB InBev CL50: the estimator's area
 * was 18 ft from the CL50 tag, on another ceiling. Coinbase: a CLG-6 island
 * inside the CLG-12 area was never cut out.
 *
 * Units: PDF points, any y direction, the same for words and rings.
 */
import { pointInPolygon, distanceToSegment, type Point, type Polygon } from './geometry.js'

export interface TagWord { text: string; x0: number; y0: number; x1: number; y1: number }

export interface CeilingTag { code: string; at: Point; height?: string }

const TAG_RE = /^[A-Z]{1,4}-?\d{1,3}[A-Z]?$/
const HEIGHT_RE = /^\d{1,2}'(\s*-?\s*\d{1,2}(\s*\d\/\d)?"?)?$/
/** Feet: an architect's tag this near an area (set outside it on a leader) is its tag. */
export const TAG_NEAR_FT = 10
/** Feet: a height this near below a code makes it a ceiling tag. */
const HEIGHT_NEAR_FT = 3

const mid = (w: TagWord): Point => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 })
const clean = (s: string) => s.trim().replace(/[”″]/g, '"').replace(/[’′]/g, "'")

/**
 * The sheet's ceiling tags. `down` is +1 when y grows down the sheet (REDBEAM's
 * normalized space) and -1 when it grows up (PDF space).
 *
 * The height is usually under the code (CL05 over 9' - 6"), but some sets draw
 * it above (Revit tags with the height oval over the code's trapezoid, #285).
 * Heights under codes are taken first; a code left without one then takes an
 * unclaimed height just above it. Each height belongs to one code, so in a
 * column of stacked tags the height under one code is not also read as the
 * height over the next.
 */
export function ceilingTags(words: readonly TagWord[], feetPerPoint: number, down: 1 | -1 = 1): CeilingTag[] {
  const near = HEIGHT_NEAR_FT / feetPerPoint
  const hts = words.filter((w) => HEIGHT_RE.test(clean(w.text))).map((w) => ({ at: mid(w), text: clean(w.text) }))
  const codes = words.flatMap((w) => {
    const t = w.text.trim().toUpperCase()
    return TAG_RE.test(t) ? [{ code: t, at: mid(w) }] : []
  })
  const used = new Set<number>()
  const height: Array<string | undefined> = codes.map(() => undefined)
  for (const side of [1, -1] as const) {
    codes.forEach((c, i) => {
      if (height[i] !== undefined) return
      let best = -1, bestD = Infinity
      hts.forEach((h, j) => {
        if (used.has(j) || Math.abs(h.at.x - c.at.x) >= near) return
        const d = (h.at.y - c.at.y) * down * side
        if (d > 0 && d < near && d < bestD) { best = j; bestD = d }
      })
      if (best >= 0) { used.add(best); height[i] = hts[best]!.text }
    })
  }
  return codes.flatMap((c, i) => {
    const h = height[i]
    return h !== undefined ? [{ code: c.code, at: c.at, height: h }] : []
  })
}

/** The tag code in a scope's label: "CL50", "CL50 - Wood", "CLG-12 Mesh". */
export function scopeCode(label: string): string | null {
  const m = /^\s*([A-Z]{1,4}-?\d{1,3}[A-Z]?)\b/i.exec(label)
  return m ? m[1]!.toUpperCase() : null
}

const inRings = (p: Point, rings: readonly Polygon[]) => rings.filter((r) => pointInPolygon(p, r)).length % 2 === 1
function distToRings(p: Point, rings: readonly Polygon[]): number {
  if (inRings(p, rings)) return 0
  let d = Infinity
  for (const r of rings) for (let i = 0; i < r.length; i++) d = Math.min(d, distanceToSegment(p, r[i]!, r[(i + 1) % r.length]!))
  return d
}

export interface TagArea { id: string; code: string; rings: Polygon[] }

export type TagFlag =
  | { kind: 'area-off-tag'; areaId: string; code: string; nearestFeet: number | null; message: string }
  | { kind: 'tag-without-area'; code: string; at: Point; message: string }
  | { kind: 'island'; areaId: string; code: string; island: string; at: Point; message: string }

/**
 * Flags, for the scopes given: an area with no tag of its scope within
 * TAG_NEAR_FT, a tag of a scope with no area of that scope on it, and another
 * scope's tag inside an area (an island to cut out, or the wrong area). A
 * scope whose code is drawn nowhere on the sheet is not judged: nothing to
 * check it against.
 */
export function checkTags(areas: readonly TagArea[], tags: readonly CeilingTag[], feetPerPoint: number): TagFlag[] {
  const flags: TagFlag[] = []
  const codes = new Set(areas.map((a) => a.code))
  const reach = TAG_NEAR_FT / feetPerPoint
  for (const a of areas) {
    const mine = tags.filter((t) => t.code === a.code)
    if (mine.length) {
      const d = Math.min(...mine.map((t) => distToRings(t.at, a.rings)))
      if (d > reach) flags.push({ kind: 'area-off-tag', areaId: a.id, code: a.code, nearestFeet: Math.round(d * feetPerPoint * 10) / 10,
        message: `no ${a.code} tag within ${TAG_NEAR_FT} ft of this area; the nearest is ${Math.round(d * feetPerPoint)} ft away: measured on another ceiling?` })
    }
    for (const t of tags) {
      if (t.code === a.code || !inRings(t.at, a.rings)) continue
      flags.push({ kind: 'island', areaId: a.id, code: a.code, island: t.code, at: t.at,
          message: `a ${t.code} tag is inside this ${a.code} area: cut that ceiling out, or the area is on the wrong ceiling` })
    }
  }
  for (const t of tags) {
    if (!codes.has(t.code)) continue
    const own = areas.filter((a) => a.code === t.code)
    if (!own.some((a) => distToRings(t.at, a.rings) <= reach))
      flags.push({ kind: 'tag-without-area', code: t.code, at: t.at, message: `a ${t.code} tag with no ${t.code} area on it: a ceiling not measured?` })
  }
  return flags
}

/**
 * Tags given for a sheet with no text: a flattened PDF whose letters are drawn
 * as shapes (Metcon A-121). Whoever read the sheet, an agent from a picture or
 * a person, writes each tag of a scope with where it sits; they then count as
 * the sheet's own tags. After the submittal pipeline's `<pdf>.tags.json`
 * sidecar (pdfgate page.given_tags). Kept in the scope's specifications by
 * page id, points normalized [0,1], y down.
 */
export const GIVEN_TAGS_KEY = 'givenTags'
export interface GivenTag { x: number; y: number; height?: string }

export function givenTagsFrom(specs: Readonly<Record<string, unknown>>, pageId: string): GivenTag[] {
  const all = specs[GIVEN_TAGS_KEY]
  if (all === null || typeof all !== 'object') return []
  const raw = (all as Record<string, unknown>)[pageId]
  if (!Array.isArray(raw)) return []
  return raw.flatMap((t): GivenTag[] => {
    if (t === null || typeof t !== 'object') return []
    const { x, y, height } = t as Record<string, unknown>
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return []
    return [{ x, y, ...(typeof height === 'string' && height.trim() ? { height: height.trim() } : {}) }]
  })
}

/** A sheet with plenty of drawing and next to no words has its text flattened into shapes. */
export function textFlattened(wordCount: number, segmentCount: number): boolean {
  return wordCount < 10 && segmentCount > 2000
}
