/**
 * Stored primitives: named, versioned, parametric products (Aaron, 2026-11-27).
 *
 * 700 Bay St. (SC-1, Parallel Open Cell) took five rebuilds as a custom
 * pattern, because a recipe is a fixed list of shapes for one geometry: it
 * cannot vary by area, and nothing in the PDF said which sizes and positions
 * its rectangles came from. A primitive keeps the PARAMETERS and lays the
 * pieces out per area when the scope is counted:
 *
 *   definition   name, version, a parameter schema, and the generator
 *   generator    code in REDBEAM that turns parameters plus one area's size
 *                into finished pieces (SKUs) and hardware
 *   scope        the definition as saved (so the PDF opens the same on any
 *                machine, and a library version bump never reprices it),
 *                the scope's values, and per-area overrides by markup id
 *
 * Generators are code, not agent-sent scripts: a takeoff tool that runs
 * whatever an agent sends could do anything to the person's machine. An
 * agent saves a primitive over a generator with its own name, defaults and
 * required fields; a new kind of geometry is a new generator in a release.
 *
 * Everything here is in INCHES. Local frame per area: `along` runs with the
 * mains from the area's left (or top) edge, `across` from its top (or left)
 * edge, as the estimator reads the drawing.
 */

import { lengthToFeet, slugOf } from './patternRecipe.js'
import { isLengthUnit, type LengthUnit } from './units.js'
import { regionArea, type Point, type Region } from './geometry.js'

/** Where a scope keeps its primitive: in its specification, so it is saved in the PDF. */
export const PRIMITIVE_KEY = 'primitive'

export type PrimitiveStatus = 'draft' | 'approved'
export type ParamKind = 'measure' | 'measures' | 'choice' | 'bool' | 'angle' | 'number'
export const PARAM_KINDS: readonly ParamKind[] = ['measure', 'measures', 'choice', 'bool', 'angle', 'number']

export interface PrimitiveParam {
  key: string
  label: string
  kind: ParamKind
  /** Plain numbers are in this unit (measure, measures). Default in. */
  unit?: LengthUnit
  choices?: string[]
  default?: unknown
  required?: boolean
  help?: string
  /** False: one value for the whole scope. Default true: an area can override it. */
  perArea?: boolean
  /** Where the viewer lists it: Layout, Members, Factory pieces, Suspension or Island size. */
  group?: string
}

export interface PrimitiveDefinition {
  version: 1
  /** Library id, a slug. */
  id: string
  name: string
  /** The library version this definition is. A scope keeps the one it was made with. */
  primitiveVersion: number
  generator: string
  parameters: PrimitiveParam[]
  description?: string
  status: PrimitiveStatus
  source?: string
  savedAt?: string
  approvedBy?: string
  approvedAt?: string
}

/** What a scope carries: the definition as used, its values, per-area overrides. */
export interface ScopePrimitive {
  definition: PrimitiveDefinition
  parameters: Record<string, unknown>
  /** Overrides by area markup id. */
  areas?: Record<string, Record<string, unknown>>
}

export type Values = Record<string, number | number[] | string | boolean | null>

export interface GenPiece {
  sku: string
  family: string
  /** Finished length, inches. */
  length: number
  mitres: number
  /** [along0, along1, across0, across1], inches in the area's frame. */
  rect: [number, number, number, number]
  /** A panel is counted each, never in linear feet. Default: a linear piece. */
  kind?: 'linear' | 'panel'
}

export interface GenHardware { key: string; label: string; qty: number; unit?: string; note?: string }

export interface GeneratedArea {
  pieces: GenPiece[]
  hardware: GenHardware[]
  /** Hanger points, [along, across] inches in the area's frame. */
  hangers?: Array<[number, number]>
}

export interface Generator {
  id: string
  label: string
  description: string
  /** The design basis, one rule a line, for the viewer. */
  rules: string[]
  schema: PrimitiveParam[]
  /** Family order for the summary: frame first, then mains, then cross. */
  families: string[]
  /** How the viewer draws each family, and its legend. Styles: frame, main, cross, panel, cut, over. */
  look: Record<string, { style: string; legend: string }>
  generate(values: Values, length: number, width: number): GeneratedArea | { errors: string[] }
  /** The island the viewer draws when no area is picked. */
  typical(values: Values): { length: number; width: number }
  /** The viewer's component sizes and suspension, for one island. */
  facts(values: Values, d: { length: number; width: number; pieces: GenPiece[]; hardware: GenHardware[]; hangers: Array<[number, number]> }): GeneratorFacts
}

export interface GeneratorFacts {
  components: Array<[string, string]>
  suspension: Array<[string, string]>
  /** Figures printed beside the drawing: along (under it) and across (to its right). */
  ticks: { along: number[]; across: number[] }
  /** One line under the drawing: where the figures are measured from. */
  note: string
  /** What the length runs along, for the drawing's dimension: "along the mains". */
  along: string
}

const r2 = (x: number) => Math.round(x * 100) / 100
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// ---------------------------------------------------------------------------
// Lengths, as the shop writes them
// ---------------------------------------------------------------------------

function gcd(a: number, b: number): number { return b === 0 ? a : gcd(b, a % b) }

function fraction(sixteenths: number): string {
  const whole = Math.floor(sixteenths / 16)
  const part = sixteenths - whole * 16
  if (part === 0) return `${whole}`
  const g = gcd(part, 16)
  return whole === 0 ? `${part / g}/${16 / g}` : `${whole}-${part / g}/${16 / g}`
}

/** 108 → 9'-0, 106 → 8'-10, 58.5 → 58-1/2in. Six feet and over in feet and inches. */
export function formatPieceLength(inches: number): string {
  const s = Math.round(inches * 16)
  if (s >= 72 * 16) {
    const ft = Math.floor(s / (12 * 16))
    return `${ft}'-${fraction(s - ft * 12 * 16)}`
  }
  return `${fraction(s)}in`
}

/** Equal pieces at most `max` long (centred seams), or full pieces from the start and the rest last. */
export function splitRun(total: number, max: number, seams: string): number[] {
  if (!(total > 1e-9)) return []
  if (!(max > 0) || total <= max + 1e-6) return [total]
  if (seams === 'from origin') {
    const out: number[] = []
    let left = total
    while (left > max + 1e-6) { out.push(max); left -= max }
    if (left > 1e-6) out.push(left)
    return out
  }
  const n = Math.ceil(total / max - 1e-9)
  return Array.from({ length: n }, () => total / n)
}

/** Evenly spaced points from a0 to a1, no farther apart than `spacing`, the first and last `fromEnd` in. */
export function spacedPoints(a0: number, a1: number, spacing: number, fromEnd: number): number[] {
  const e = Math.min(Math.max(0, fromEnd), (a1 - a0) / 2)
  const span = a1 - a0 - 2 * e
  const n = span > 1e-6 ? Math.ceil(span / spacing - 1e-9) + 1 : 1
  return Array.from({ length: n }, (_, i) => (n === 1 ? (a0 + a1) / 2 : a0 + e + (span * i) / (n - 1)))
}

/** A size as the viewer prints it: 58-1/2", 9'-0. */
const inchText = (v: number): string => formatPieceLength(v).replace(/in$/, '"')
/** A typed figure: 207.125, never 207.12499999999997. */
const fig = (v: number): string => String(Math.round(v * 1000) / 1000)
const numOf = (values: Values, k: string): number | null => (typeof values[k] === 'number' ? (values[k] as number) : null)
const listOf = (values: Values, k: string): number[] => (Array.isArray(values[k]) ? (values[k] as number[]) : [])
const qtyOf = (hw: readonly GenHardware[], k: string): number => hw.find((h) => h.key === k)?.qty ?? 0
/** The widest gap between hangers on one line; `line` 1 groups by across (runs along), 0 by along. */
function widestGap(points: ReadonlyArray<[number, number]>, line: 0 | 1): number {
  const by = new Map<number, number[]>()
  for (const p of points) { const k = Math.round(p[line] * 1000); by.set(k, [...(by.get(k) ?? []), p[1 - line]!]) }
  let w = 0
  for (const xs of by.values()) { xs.sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) w = Math.max(w, xs[i]! - xs[i - 1]!) }
  return w
}
function hangerFacts(values: Values, hangers: ReadonlyArray<[number, number]>, line: 0 | 1, carriedOn: string, fromEndDefault = 'At the ends'): Array<[string, string]> {
  const sp = numOf(values, 'hangerSpacing')
  const fe = numOf(values, 'hangerFromEnd')
  return [
    ['Hanger spacing (max)', sp !== null ? `${fig(sp)}"` : 'Not set: ask before pricing'],
    ['First hanger from the end', fe ? `${fig(fe)}"` : fromEndDefault],
    ['Carried on', carriedOn],
    ['Hangers on this island', hangers.length > 0 ? `${hangers.length}, at most ${inchText(widestGap(hangers, line))} apart` : '—'],
  ]
}
/** Gaps between member faces across a span: the openings a person sees. */
function openingsOf(centres: readonly number[], span: number, face: number, frame: number): number[] {
  const faces = [frame, ...[...centres].sort((a, b) => a - b).flatMap((c) => [c - face / 2, c + face / 2]), span - frame]
  const out: number[] = []
  for (let i = 0; i + 1 < faces.length; i += 2) out.push(faces[i + 1]! - faces[i]!)
  return out
}

// ---------------------------------------------------------------------------
// Parallel Open Cell (700 Bay St., SC-1)
// ---------------------------------------------------------------------------

/** Area keys every generator takes: the island's exact outside size, and how drawn sizes round. */
const AREA_SIZE_PARAMS: PrimitiveParam[] = [
  { key: 'length', label: 'Outside length (along the mains)', kind: 'measure', group: 'Island size', help: 'Exact outside size from the drawing. Default: the drawn area, rounded to sizeRounding.' },
  { key: 'width', label: 'Outside width', kind: 'measure', group: 'Island size', help: 'Exact outside size from the drawing. Default: the drawn area, rounded to sizeRounding.' },
  { key: 'sizeRounding', label: 'Round drawn sizes to', kind: 'measure', default: 1, group: 'Island size', help: 'A drawn area is measured and rounded to this before pieces are cut.' },
]

const OPEN_CELL_SCHEMA: PrimitiveParam[] = [
  { key: 'memberWidth', label: 'Member face width', kind: 'measure', default: 2, required: true, group: 'Members' },
  { key: 'memberDepth', label: 'Member depth', kind: 'measure', default: 6, group: 'Members', help: 'Finish only: not geometry.' },
  { key: 'mainsDirection', label: 'Mains direction', kind: 'angle', default: null, group: 'Layout', help: 'Degrees on the sheet, 0 = left to right, 90 = top to bottom. Default: the scope\'s pattern direction, else 0.' },
  { key: 'mainPositions', label: 'Main centrelines', kind: 'measures', required: true, group: 'Layout', help: 'Interior mains, centrelines (OC) measured in from the top edge (the left edge when the mains run up and down); the frame is not listed.' },
  { key: 'crossPositions', label: 'Cross centrelines', kind: 'measures', required: true, group: 'Layout', help: 'Interior cross members, centrelines (OC) measured in from the left edge (the top edge when the mains run up and down); the frame is not listed.' },
  { key: 'frame', label: 'Perimeter frame', kind: 'choice', choices: ['none', 'square', 'mitred'], default: 'mitred', group: 'Members' },
  { key: 'crossJoin', label: 'Where members meet', kind: 'choice', choices: ['mains through', 'cross through', 'both through'], default: 'mains through', group: 'Members', help: 'mains through: cross members are cut between main faces. both through: both run full length, notched.' },
  { key: 'maxPiece', label: 'Longest factory piece', kind: 'measure', default: 120, required: true, group: 'Factory pieces' },
  { key: 'seams', label: 'Seams', kind: 'choice', choices: ['centred', 'from origin'], default: 'centred', group: 'Factory pieces', help: 'centred: each run in equal pieces; from origin: full pieces from the start, the rest last.' },
  { key: 'hangerSpacing', label: 'Hanger spacing (max)', kind: 'measure', group: 'Suspension', help: 'No default: ask. Hangers along every main and frame main, spaced evenly, no farther apart than this.' },
  { key: 'hangerFromEnd', label: 'First hanger from the end', kind: 'measure', default: 0, group: 'Suspension', help: 'How far in from each end of a run the first and last hangers sit. 0: at the ends.' },
  ...AREA_SIZE_PARAMS,
]

function openCell(values: Values, L: number, W: number): GeneratedArea | { errors: string[] } {
  const errors: string[] = []
  const w = values['memberWidth'] as number
  const maxPiece = values['maxPiece'] as number
  const frame = values['frame'] as string
  const seams = values['seams'] as string
  const join = values['crossJoin'] as string
  const fw = frame === 'none' ? 0 : w
  if (!(w > 0)) errors.push('memberWidth: must be more than zero')
  if (!(maxPiece > 0)) errors.push('maxPiece: must be more than zero')
  if (!(L > 2 * fw) || !(W > 2 * fw)) errors.push(`length/width: ${formatPieceLength(L)} by ${formatPieceLength(W)} leaves no room inside the frame`)
  const check = (key: string, list: number[], span: number) => {
    const sorted = [...list].sort((a, b) => a - b)
    sorted.forEach((c, i) => {
      if (c - w / 2 < fw - 1e-6 || c + w / 2 > span - fw + 1e-6) {
        errors.push(`${key}[${list.indexOf(c)}]: ${c} in puts the member outside the frame (inside faces at ${fw} and ${span - fw} in)`)
      }
      if (i > 0 && c - sorted[i - 1]! < w - 1e-6) errors.push(`${key}: ${sorted[i - 1]} and ${c} in are closer than one member width (${w} in)`)
    })
    return sorted
  }
  const mains = check('mainPositions', values['mainPositions'] as number[], W)
  const cross = check('crossPositions', values['crossPositions'] as number[], L)
  if (errors.length > 0) return { errors }

  const pieces: GenPiece[] = []
  let seamsCount = 0
  /** Runs that carry hangers: along from a0 to a1, at across c. */
  const hangerRuns: Array<{ a0: number; a1: number; c: number }> = []
  const name = (family: string, len: number, mitres: number) =>
    `${family} ${formatPieceLength(len)}${mitres > 0 ? ` mitre ${mitres} end${mitres > 1 ? 's' : ''}` : ''}`
  /** A run cut into factory pieces; `place` gives each piece its rectangle from its start and end along the run. */
  const run = (family: string, total: number, mitredEnds: boolean, place: (s: number, e: number) => GenPiece['rect']) => {
    const lens = splitRun(total, maxPiece, seams)
    seamsCount += Math.max(0, lens.length - 1)
    let at = 0
    lens.forEach((len, i) => {
      const mitres = mitredEnds ? (i === 0 ? 1 : 0) + (i === lens.length - 1 ? 1 : 0) : 0
      pieces.push({ sku: name(family, len, mitres), family, length: len, mitres, rect: place(at, at + len) })
      at += len
    })
  }

  // The frame.
  if (frame === 'mitred') {
    for (const c0 of [0, W - w]) { run('Frame main', L, true, (s, e) => [s, e, c0, c0 + w]); hangerRuns.push({ a0: 0, a1: L, c: c0 + w / 2 }) }
    for (const a0 of [0, L - w]) run('Frame end', W, true, (s, e) => [a0, a0 + w, Math.max(s, w), Math.min(e, W - w)])
  } else if (frame === 'square') {
    for (const c0 of [0, W - w]) { run('Frame main', L, false, (s, e) => [s, e, c0, c0 + w]); hangerRuns.push({ a0: 0, a1: L, c: c0 + w / 2 }) }
    for (const a0 of [0, L - w]) run('Frame end', W - 2 * w, false, (s, e) => [a0, a0 + w, w + s, w + e])
  }

  const mainsThrough = join === 'mains through' || join === 'both through'
  const crossThrough = join === 'cross through' || join === 'both through'
  const gaps = (lines: number[], span: number): Array<[number, number]> => {
    const faces = [fw, ...lines.flatMap((c) => [c - w / 2, c + w / 2]), span - fw]
    const out: Array<[number, number]> = []
    for (let i = 0; i + 1 < faces.length; i += 2) if (faces[i + 1]! - faces[i]! > 1e-6) out.push([faces[i]!, faces[i + 1]!])
    return out
  }
  // Mains, the long direction.
  for (const c of mains) {
    if (mainsThrough) { run('Main', L - 2 * fw, false, (s, e) => [fw + s, fw + e, c - w / 2, c + w / 2]); hangerRuns.push({ a0: fw, a1: L - fw, c }) }
    else for (const [s0, s1] of gaps(cross, L)) { run('Main', s1 - s0, false, (s, e) => [s0 + s, s0 + e, c - w / 2, c + w / 2]); hangerRuns.push({ a0: s0, a1: s1, c }) }
  }
  // Cross members.
  for (const x of cross) {
    if (crossThrough) run('Cross', W - 2 * fw, false, (s, e) => [x - w / 2, x + w / 2, fw + s, fw + e])
    else for (const [s0, s1] of gaps(mains, W)) run('Cross', s1 - s0, false, (s, e) => [x - w / 2, x + w / 2, s0 + s, s0 + e])
  }

  const lines = (frame === 'none' ? 0 : 2)
  const hardware: GenHardware[] = [
    { key: 'seams', label: 'Seams', qty: seamsCount },
    { key: 'crossings', label: 'Crossings', qty: (mains.length + lines) * (cross.length + lines) },
  ]
  if (frame === 'mitred') hardware.push({ key: 'mitred-corners', label: 'Mitred corners', qty: 4 })
  const spacing = values['hangerSpacing']
  const hangers: Array<[number, number]> = []
  if (typeof spacing === 'number' && spacing > 0) {
    const fromEnd = numOf(values, 'hangerFromEnd') ?? 0
    for (const r of hangerRuns) for (const a of spacedPoints(r.a0, r.a1, spacing, fromEnd)) hangers.push([a, r.c])
    hardware.push({ key: 'hangers', label: 'Hangers', qty: hangers.length })
  }
  return { pieces, hardware, hangers }
}

function openCellFacts(values: Values, d: { length: number; width: number; pieces: GenPiece[]; hardware: GenHardware[]; hangers: Array<[number, number]> }): GeneratorFacts {
  const face = numOf(values, 'memberWidth') ?? 0
  const frameW = values['frame'] === 'none' ? 0 : face
  const along = openingsOf(listOf(values, 'crossPositions'), d.length, face, frameW)
  const across = openingsOf(listOf(values, 'mainPositions'), d.width, face, frameW)
  const longest = d.pieces.reduce((m, p) => Math.max(m, p.length), 0)
  const maxPiece = numOf(values, 'maxPiece')
  return {
    components: [
      ['Member section', face > 0 ? `${fig(face)}" face × ${numOf(values, 'memberDepth') !== null ? fig(numOf(values, 'memberDepth')!) : '—'}" deep` : '—'],
      ['Longest factory piece', `${maxPiece !== null ? formatPieceLength(maxPiece) : '—'}${longest > 0 ? ` (longest cut here ${formatPieceLength(longest)})` : ''}`],
      ['Frame', `${String(values['frame'] ?? '—')}${values['frame'] === 'mitred' ? `, ${qtyOf(d.hardware, 'mitred-corners')} mitred corners` : ''}`],
      ['Where members meet', `${String(values['crossJoin'] ?? '—')}, ${qtyOf(d.hardware, 'crossings')} crossings`],
      ['Largest opening', along.length > 0 && across.length > 0 ? `${inchText(Math.max(...along))} × ${inchText(Math.max(...across))} clear` : '—'],
      ['Smallest opening', along.length > 0 && across.length > 0 ? `${inchText(Math.min(...along))} × ${inchText(Math.min(...across))} clear` : '—'],
    ],
    suspension: hangerFacts(values, d.hangers, 1, 'Every main and frame main'),
    ticks: { along: listOf(values, 'crossPositions'), across: listOf(values, 'mainPositions') },
    note: 'Centrelines in inches, mains from the top edge, cross members from the left edge.',
    along: 'along the mains',
  }
}

function openCellTypical(values: Values): { length: number; width: number } {
  const w = numOf(values, 'memberWidth') ?? 2
  // As much again past the last centreline as before the first.
  const fit = (list: number[]) => (list.length === 0 ? 120 : Math.max(...list) + Math.max(Math.min(...list), w))
  return { length: numOf(values, 'length') ?? fit(listOf(values, 'crossPositions')), width: numOf(values, 'width') ?? fit(listOf(values, 'mainPositions')) }
}

const pieceName = (family: string, len: number, extra = '') => `${family} ${formatPieceLength(len)}${extra}`

// ---------------------------------------------------------------------------
// Linear baffles
// ---------------------------------------------------------------------------

const BAFFLE_SCHEMA: PrimitiveParam[] = [
  { key: 'baffleThickness', label: 'Baffle thickness', kind: 'measure', default: 1, required: true, group: 'Members' },
  { key: 'baffleHeight', label: 'Baffle height (drop)', kind: 'measure', default: 12, group: 'Members', help: 'Finish only: not geometry.' },
  { key: 'endCaps', label: 'End caps', kind: 'bool', default: true, group: 'Members', help: 'A cap on both ends of every baffle line.' },
  { key: 'mainsDirection', label: 'Baffle direction', kind: 'angle', default: null, group: 'Layout', help: 'Degrees on the sheet, 0 = left to right, 90 = top to bottom. Default: the scope\'s pattern direction, else 0.' },
  { key: 'spacing', label: 'Baffle spacing (OC)', kind: 'measure', default: 12, required: true, group: 'Layout' },
  { key: 'firstBaffle', label: 'First baffle centreline', kind: 'measure', group: 'Layout', help: 'Measured in from the top edge (the left edge when baffles run up and down). Default: baffles centred, both edge margins equal.' },
  { key: 'endClearance', label: 'Clear at each end', kind: 'measure', default: 0, group: 'Layout', help: 'How far each baffle line stops short of the island\'s ends.' },
  { key: 'maxPiece', label: 'Longest factory piece', kind: 'measure', default: 144, required: true, group: 'Factory pieces' },
  { key: 'seams', label: 'Seams', kind: 'choice', choices: ['centred', 'from origin'], default: 'centred', group: 'Factory pieces', help: 'centred: each line in equal pieces; from origin: full pieces from the start, the rest last.' },
  { key: 'hangerSpacing', label: 'Hanger spacing (max)', kind: 'measure', group: 'Suspension', help: 'No default: ask. Every baffle piece hangs on its own, on at least two hangers, no farther apart than this.' },
  { key: 'hangerFromEnd', label: 'First hanger from the end', kind: 'measure', default: 6, group: 'Suspension', help: 'How far in from each end of a piece the first and last hangers sit.' },
  ...AREA_SIZE_PARAMS,
]

function baffleLines(values: Values, W: number): number[] {
  const t = numOf(values, 'baffleThickness') ?? 0
  const s = numOf(values, 'spacing') ?? 0
  const first = numOf(values, 'firstBaffle')
  if (!(s > 0) || W < t) return []
  if (first === null) {
    const n = Math.floor((W - t) / s + 1e-9) + 1
    const start = (W - (n - 1) * s) / 2
    return Array.from({ length: n }, (_, i) => start + i * s)
  }
  const n = Math.floor((W - t / 2 - first) / s + 1e-9) + 1
  return Array.from({ length: Math.max(0, n) }, (_, i) => first + i * s)
}

function linearBaffle(values: Values, L: number, W: number): GeneratedArea | { errors: string[] } {
  const errors: string[] = []
  const t = numOf(values, 'baffleThickness') ?? 0
  const s = numOf(values, 'spacing') ?? 0
  const maxPiece = numOf(values, 'maxPiece') ?? 0
  const clear = numOf(values, 'endClearance') ?? 0
  const first = numOf(values, 'firstBaffle')
  if (!(t > 0)) errors.push('baffleThickness: must be more than zero')
  if (!(s >= t)) errors.push(`spacing: ${fig(s)} in is less than one baffle (${fig(t)} in)`)
  if (!(maxPiece > 0)) errors.push('maxPiece: must be more than zero')
  if (!(L - 2 * clear > 0)) errors.push(`endClearance: ${fig(clear)} in at each end leaves nothing of ${formatPieceLength(L)}`)
  if (first !== null && (first < t / 2 || first > W - t / 2)) errors.push(`firstBaffle: ${fig(first)} in puts the baffle outside the island (0 to ${fig(W)} in)`)
  if (errors.length > 0) return { errors }
  const lines = baffleLines(values, W)
  if (lines.length === 0) return { errors: [`width: ${formatPieceLength(W)} holds no baffle`] }
  const pieces: GenPiece[] = []
  const hangers: Array<[number, number]> = []
  const hs = numOf(values, 'hangerSpacing')
  const fromEnd = numOf(values, 'hangerFromEnd') ?? 0
  let seams = 0
  for (const c of lines) {
    const lens = splitRun(L - 2 * clear, maxPiece, values['seams'] as string)
    seams += Math.max(0, lens.length - 1)
    let at = clear
    for (const len of lens) {
      pieces.push({ sku: pieceName('Baffle', len), family: 'Baffle', length: len, mitres: 0, rect: [at, at + len, c - t / 2, c + t / 2] })
      if (hs !== null && hs > 0) for (const a of spacedPoints(at, at + len, hs, fromEnd)) hangers.push([a, c])
      at += len
    }
  }
  const hardware: GenHardware[] = [{ key: 'seams', label: 'Splices', qty: seams }]
  if (values['endCaps'] === true) hardware.push({ key: 'end-caps', label: 'End caps', qty: lines.length * 2 })
  if (hangers.length > 0) hardware.push({ key: 'hangers', label: 'Hangers', qty: hangers.length })
  return { pieces, hardware, hangers }
}

function baffleFacts(values: Values, d: { length: number; width: number; pieces: GenPiece[]; hardware: GenHardware[]; hangers: Array<[number, number]> }): GeneratorFacts {
  const t = numOf(values, 'baffleThickness') ?? 0
  const h = numOf(values, 'baffleHeight')
  const lines = baffleLines(values, d.width)
  const longest = d.pieces.reduce((m, p) => Math.max(m, p.length), 0)
  const maxPiece = numOf(values, 'maxPiece')
  const s = numOf(values, 'spacing') ?? 0
  return {
    components: [
      ['Baffle section', `${fig(t)}" thick × ${h !== null ? fig(h) : '—'}" drop`],
      ['Baffle lines', lines.length > 0 ? `${lines.length} at ${fig(s)}" OC` : '—'],
      ['Edge margins', lines.length > 0 ? `${inchText(lines[0]!)} and ${inchText(d.width - lines[lines.length - 1]!)} to the centreline` : '—'],
      ['Clear opening between baffles', s > t ? inchText(s - t) : '—'],
      ['Longest factory piece', `${maxPiece !== null ? formatPieceLength(maxPiece) : '—'}${longest > 0 ? ` (longest cut here ${formatPieceLength(longest)})` : ''}`],
      ['End caps', values['endCaps'] === true ? String(qtyOf(d.hardware, 'end-caps')) : 'None'],
    ],
    suspension: hangerFacts(values, d.hangers, 1, 'Every baffle piece on its own, two or more each'),
    ticks: { along: [], across: lines },
    note: 'Baffle centrelines in inches from the top edge.',
    along: 'along the baffles',
  }
}

// ---------------------------------------------------------------------------
// Linear planks on carriers
// ---------------------------------------------------------------------------

const PLANK_SCHEMA: PrimitiveParam[] = [
  { key: 'plankWidth', label: 'Plank face width', kind: 'measure', default: 6, required: true, group: 'Members' },
  { key: 'gap', label: 'Reveal between planks', kind: 'measure', default: 0.5, group: 'Members' },
  { key: 'trim', label: 'Perimeter trim', kind: 'bool', default: true, group: 'Members' },
  { key: 'mainsDirection', label: 'Plank direction', kind: 'angle', default: null, group: 'Layout', help: 'Degrees on the sheet, 0 = left to right, 90 = top to bottom. Default: the scope\'s pattern direction, else 0.' },
  { key: 'rows', label: 'Row layout', kind: 'choice', choices: ['centred', 'from origin'], default: 'centred', group: 'Layout', help: 'centred: equal ripped rows at both edges; from origin: full rows from the top edge, the ripped row last. No ripped row is narrower than half a plank.' },
  { key: 'maxPiece', label: 'Longest plank', kind: 'measure', default: 96, required: true, group: 'Factory pieces' },
  { key: 'stagger', label: 'End-joint stagger', kind: 'choice', choices: ['none', 'half', 'third'], default: 'half', group: 'Factory pieces', help: 'Each row starts this far into a plank from the row before, so end joints do not line up.' },
  { key: 'carrierMax', label: 'Longest carrier', kind: 'measure', default: 144, group: 'Factory pieces' },
  { key: 'carrierSpacing', label: 'Carrier spacing (max)', kind: 'measure', default: 48, required: true, group: 'Suspension', help: 'Carriers run across the planks, evenly spaced, no farther apart than this.' },
  { key: 'carrierFromEnd', label: 'First carrier from the end', kind: 'measure', default: 12, group: 'Suspension' },
  { key: 'hangerSpacing', label: 'Hanger spacing (max)', kind: 'measure', group: 'Suspension', help: 'No default: ask. Hangers along every carrier, spaced evenly, no farther apart than this.' },
  { key: 'hangerFromEnd', label: 'First hanger from the end', kind: 'measure', default: 6, group: 'Suspension' },
  ...AREA_SIZE_PARAMS,
]

/** Plank rows across the width: [start, width, ripped]. */
function plankRows(values: Values, W: number): Array<{ c0: number; w: number; ripped: boolean }> {
  const pw = numOf(values, 'plankWidth') ?? 0
  const gap = numOf(values, 'gap') ?? 0
  const m = pw + gap
  if (!(pw > 0)) return []
  let full = Math.floor((W + gap) / m + 1e-9)
  const rows: Array<{ c0: number; w: number; ripped: boolean }> = []
  const rest = (n: number) => W - (n * m - gap)
  if (rest(full) <= 1e-6) {
    for (let i = 0; i < full; i++) rows.push({ c0: i * m, w: pw, ripped: false })
    return rows
  }
  if (values['rows'] === 'from origin') {
    let rip = W - full * m
    while (rip < pw / 2 - 1e-6 && full > 0) { full--; rip += m }
    for (let i = 0; i < full; i++) rows.push({ c0: i * m, w: pw, ripped: false })
    if (rip > 1e-6) rows.push({ c0: full * m, w: rip, ripped: true })
    return rows
  }
  let rip = (rest(full) - 2 * gap) / 2
  while (rip < pw / 2 - 1e-6 && full > 0) { full--; rip = (rest(full) - 2 * gap) / 2 }
  if (rip > 1e-6) rows.push({ c0: 0, w: rip, ripped: true })
  const start = rip > 1e-6 ? rip + gap : 0
  for (let i = 0; i < full; i++) rows.push({ c0: start + i * m, w: pw, ripped: false })
  if (rip > 1e-6) rows.push({ c0: W - rip, w: rip, ripped: true })
  return rows
}

function plankSlat(values: Values, L: number, W: number): GeneratedArea | { errors: string[] } {
  const errors: string[] = []
  const pw = numOf(values, 'plankWidth') ?? 0
  const maxPiece = numOf(values, 'maxPiece') ?? 0
  const cs = numOf(values, 'carrierSpacing') ?? 0
  const carrierMax = numOf(values, 'carrierMax') ?? 144
  if (!(pw > 0)) errors.push('plankWidth: must be more than zero')
  if (!(maxPiece > 0)) errors.push('maxPiece: must be more than zero')
  if (!(cs > 0)) errors.push('carrierSpacing: must be more than zero')
  if (!(carrierMax > 0)) errors.push('carrierMax: must be more than zero')
  if (errors.length > 0) return { errors }
  const rows = plankRows(values, W)
  if (rows.length === 0) return { errors: [`width: ${formatPieceLength(W)} holds no plank`] }
  const pieces: GenPiece[] = []
  const stagger = values['stagger'] === 'half' ? 2 : values['stagger'] === 'third' ? 3 : 1
  let joints = 0
  rows.forEach((r, i) => {
    const off = ((i % stagger) * maxPiece) / stagger
    const lens: number[] = []
    let left = L
    if (off > 1e-6) { const f = Math.min(off, left); lens.push(f); left -= f }
    while (left > maxPiece + 1e-6) { lens.push(maxPiece); left -= maxPiece }
    if (left > 1e-6) lens.push(left)
    joints += Math.max(0, lens.length - 1)
    let at = 0
    for (const len of lens) {
      pieces.push({
        sku: pieceName(r.ripped ? 'Plank ripped' : 'Plank', len, r.ripped ? ` × ${formatPieceLength(r.w)}` : ''),
        family: r.ripped ? 'Plank ripped' : 'Plank', length: len, mitres: 0, rect: [at, at + len, r.c0, r.c0 + r.w],
      })
      at += len
    }
  })
  if (values['trim'] === true) {
    const t = 1
    for (const c0 of [0, W - t]) { let at = 0; for (const len of splitRun(L, carrierMax, 'from origin')) { pieces.push({ sku: pieceName('Trim', len), family: 'Trim', length: len, mitres: 0, rect: [at, at + len, c0, c0 + t] }); at += len } }
    for (const a0 of [0, L - t]) { let at = t; for (const len of splitRun(W - 2 * t, carrierMax, 'from origin')) { pieces.push({ sku: pieceName('Trim', len), family: 'Trim', length: len, mitres: 0, rect: [a0, a0 + t, at, at + len] }); at += len } }
  }
  const carriers = spacedPoints(0, L, cs, numOf(values, 'carrierFromEnd') ?? 0)
  let carrierSplices = 0
  const hangers: Array<[number, number]> = []
  const hs = numOf(values, 'hangerSpacing')
  for (const a of carriers) {
    const lens = splitRun(W, carrierMax, 'from origin')
    carrierSplices += Math.max(0, lens.length - 1)
    let at = 0
    for (const len of lens) { pieces.push({ sku: pieceName('Carrier', len), family: 'Carrier', length: len, mitres: 0, rect: [a - 0.75, a + 0.75, at, at + len] }); at += len }
    if (hs !== null && hs > 0) for (const c of spacedPoints(0, W, hs, numOf(values, 'hangerFromEnd') ?? 0)) hangers.push([a, c])
  }
  const hardware: GenHardware[] = [
    { key: 'seams', label: 'Plank end joints', qty: joints },
    { key: 'plank-clips', label: 'Plank clips', qty: rows.length * carriers.length },
    { key: 'carrier-splices', label: 'Carrier splices', qty: carrierSplices },
  ]
  if (hangers.length > 0) hardware.push({ key: 'hangers', label: 'Hangers', qty: hangers.length })
  return { pieces, hardware, hangers }
}

function plankFacts(values: Values, d: { length: number; width: number; pieces: GenPiece[]; hardware: GenHardware[]; hangers: Array<[number, number]> }): GeneratorFacts {
  const rows = plankRows(values, d.width)
  const ripped = rows.filter((r) => r.ripped)
  const carriers = spacedPoints(0, d.length, numOf(values, 'carrierSpacing') ?? 48, numOf(values, 'carrierFromEnd') ?? 0)
  const pw = numOf(values, 'plankWidth') ?? 0
  const maxPiece = numOf(values, 'maxPiece')
  const gaps = carriers.slice(1).map((a, i) => a - carriers[i]!)
  return {
    components: [
      ['Plank', `${fig(pw)}" face, ${fig(numOf(values, 'gap') ?? 0)}" reveal, ${fig(pw + (numOf(values, 'gap') ?? 0))}" module`],
      ['Rows', `${rows.length - ripped.length} full${ripped.length > 0 ? `, ${ripped.length} ripped to ${inchText(ripped[0]!.w)}` : ''}`],
      ['Longest plank', `${maxPiece !== null ? formatPieceLength(maxPiece) : '—'}, ${String(values['stagger'] ?? 'none')} stagger, ${qtyOf(d.hardware, 'seams')} end joints`],
      ['Carriers', `${carriers.length} across${gaps.length > 0 ? `, at most ${inchText(Math.max(...gaps))} apart` : ''}`],
      ['Plank clips', `${qtyOf(d.hardware, 'plank-clips')}, one where each row crosses a carrier`],
      ['Perimeter trim', values['trim'] === true ? 'Yes' : 'None'],
    ],
    suspension: hangerFacts(values, d.hangers, 0, 'Every carrier'),
    ticks: { along: carriers, across: [] },
    note: 'Carrier centrelines in inches from the left edge.',
    along: 'along the planks',
  }
}

// ---------------------------------------------------------------------------
// Lay-in panels in an exposed tee grid
// ---------------------------------------------------------------------------

const PANEL_SCHEMA: PrimitiveParam[] = [
  { key: 'moduleAlong', label: 'Panel size along the mains', kind: 'measure', default: 24, required: true, group: 'Members', help: 'Cross tees sit this far apart.' },
  { key: 'moduleAcross', label: 'Panel size across (main spacing)', kind: 'measure', default: 48, required: true, group: 'Members', help: 'Mains sit this far apart; cross tees are this long.' },
  { key: 'teeFace', label: 'Tee face', kind: 'measure', default: 0.9375, group: 'Members' },
  { key: 'mainsDirection', label: 'Mains direction', kind: 'angle', default: null, group: 'Layout', help: 'Degrees on the sheet, 0 = left to right, 90 = top to bottom. Default: the scope\'s pattern direction, else 0.' },
  { key: 'layout', label: 'Grid layout', kind: 'choice', choices: ['centred', 'from origin'], default: 'centred', group: 'Layout', help: 'centred: equal border panels at both edges, none less than half a panel; from origin: full panels from the top left corner, cut panels last.' },
  { key: 'mainLength', label: 'Main tee length', kind: 'measure', default: 144, group: 'Factory pieces' },
  { key: 'wallAngleLength', label: 'Wall angle length', kind: 'measure', default: 120, group: 'Factory pieces' },
  { key: 'hangerSpacing', label: 'Hanger wire spacing (max)', kind: 'measure', default: 48, group: 'Suspension', help: 'Along every main.' },
  { key: 'hangerFromEnd', label: 'First wire from the end', kind: 'measure', default: 8, group: 'Suspension' },
  ...AREA_SIZE_PARAMS,
]

/** Grid lines across a span: full modules, with equal borders (centred) or the cut last. */
function gridLines(span: number, m: number, layout: string): number[] {
  if (!(m > 0)) return []
  const n = Math.floor(span / m + 1e-9)
  const rem = span - n * m
  if (layout === 'from origin' || rem <= 1e-6) {
    const out: number[] = []
    for (let x = m; x < span - 1e-6; x += m) out.push(x)
    return out
  }
  if (n === 0) return []
  const b = (rem + m) / 2
  const out: number[] = [b]
  for (let i = 1; i < n; i++) out.push(b + i * m)
  return out
}

function panelGrid(values: Values, L: number, W: number): GeneratedArea | { errors: string[] } {
  const errors: string[] = []
  const ma = numOf(values, 'moduleAlong') ?? 0
  const mc = numOf(values, 'moduleAcross') ?? 0
  const tf = numOf(values, 'teeFace') ?? 0.9375
  const mainLen = numOf(values, 'mainLength') ?? 144
  const waLen = numOf(values, 'wallAngleLength') ?? 120
  if (!(ma > 0)) errors.push('moduleAlong: must be more than zero')
  if (!(mc > 0)) errors.push('moduleAcross: must be more than zero')
  if (!(mainLen > 0)) errors.push('mainLength: must be more than zero')
  if (!(waLen > 0)) errors.push('wallAngleLength: must be more than zero')
  if (errors.length > 0) return { errors }
  const layout = values['layout'] as string
  const crossAt = gridLines(L, ma, layout)
  const mainsAt = gridLines(W, mc, layout)
  const pieces: GenPiece[] = []
  const bA = [0, ...crossAt, L]
  const bC = [0, ...mainsAt, W]
  const dims = (a: number, c: number) => `${formatPieceLength(a).replace(/in$/, '')} × ${formatPieceLength(c)}`
  // Panels first, so the tees draw over them.
  for (let i = 0; i + 1 < bA.length; i++) for (let j = 0; j + 1 < bC.length; j++) {
    const a = bA[i + 1]! - bA[i]!, c = bC[j + 1]! - bC[j]!
    const full = Math.abs(a - ma) < 1e-6 && Math.abs(c - mc) < 1e-6
    pieces.push({ sku: full ? `Panel ${dims(a, c)}` : `Panel cut ${dims(a, c)}`, family: full ? 'Panel' : 'Panel cut', length: Math.max(a, c), mitres: 0, rect: [bA[i]!, bA[i + 1]!, bC[j]!, bC[j + 1]!], kind: 'panel' })
  }
  let splices = 0
  const hangers: Array<[number, number]> = []
  const hs = numOf(values, 'hangerSpacing')
  for (const c of mainsAt) {
    const lens = splitRun(L, mainLen, 'from origin')
    splices += Math.max(0, lens.length - 1)
    let at = 0
    for (const len of lens) { pieces.push({ sku: pieceName('Main tee', len), family: 'Main tee', length: len, mitres: 0, rect: [at, at + len, c - tf / 2, c + tf / 2] }); at += len }
    if (hs !== null && hs > 0) for (const a of spacedPoints(0, L, hs, numOf(values, 'hangerFromEnd') ?? 0)) hangers.push([a, c])
  }
  for (let j = 0; j + 1 < bC.length; j++) {
    const c0 = bC[j]!, c1 = bC[j + 1]!
    const len = c1 - c0
    const full = Math.abs(len - mc) < 1e-6
    for (const a of crossAt) {
      pieces.push({
        sku: full ? pieceName('Cross tee', len) : pieceName('Cross tee cut', len), family: full ? 'Cross tee' : 'Cross tee cut', length: len, mitres: 0,
        rect: [a - tf / 2, a + tf / 2, c0 + (j > 0 ? tf / 2 : 0), c1 - (j + 2 < bC.length ? tf / 2 : 0)],
      })
    }
  }
  const t = 1
  for (const c0 of [0, W - t]) { let at = 0; for (const len of splitRun(L, waLen, 'from origin')) { pieces.push({ sku: pieceName('Wall angle', len), family: 'Wall angle', length: len, mitres: 0, rect: [at, at + len, c0, c0 + t] }); at += len } }
  for (const a0 of [0, L - t]) { let at = t; for (const len of splitRun(W - 2 * t, waLen, 'from origin')) { pieces.push({ sku: pieceName('Wall angle', len), family: 'Wall angle', length: len, mitres: 0, rect: [a0, a0 + t, at, at + len] }); at += len } }
  const hardware: GenHardware[] = [
    { key: 'seams', label: 'Main tee splices', qty: splices },
    { key: 'area', label: 'Ceiling area', qty: r2(L * W / 144), unit: 'SF' },
  ]
  if (hangers.length > 0) hardware.push({ key: 'hangers', label: 'Hanger wires', qty: hangers.length })
  return { pieces, hardware, hangers }
}

function panelFacts(values: Values, d: { length: number; width: number; pieces: GenPiece[]; hardware: GenHardware[]; hangers: Array<[number, number]> }): GeneratorFacts {
  const ma = numOf(values, 'moduleAlong') ?? 0
  const mc = numOf(values, 'moduleAcross') ?? 0
  const layout = values['layout'] as string
  const crossAt = gridLines(d.length, ma, layout)
  const mainsAt = gridLines(d.width, mc, layout)
  const count = (f: string) => d.pieces.filter((p) => p.family === f).length
  const border = (lines: number[], span: number) => (lines.length === 0 ? span : Math.min(lines[0]!, span - lines[lines.length - 1]!))
  const waLf = d.pieces.filter((p) => p.family === 'Wall angle').reduce((s, p) => s + p.length, 0) / 12
  return {
    components: [
      ['Grid module', `${inchText(ma)} along × ${inchText(mc)} across`],
      ['Tee face', `${inchText(numOf(values, 'teeFace') ?? 0.9375)}`],
      ['Mains', `${mainsAt.length} runs, ${inchText(mc)} OC, ${formatPieceLength(numOf(values, 'mainLength') ?? 144)} tees, ${qtyOf(d.hardware, 'seams')} splices`],
      ['Cross tees', `${count('Cross tee')} full, ${count('Cross tee cut')} cut at the border`],
      ['Panels', `${count('Panel')} full, ${count('Panel cut')} cut`],
      ['Smallest border', `${inchText(border(crossAt, d.length))} along, ${inchText(border(mainsAt, d.width))} across`],
      ['Wall angle', `${Math.round(waLf * 10) / 10} LF`],
    ],
    suspension: hangerFacts(values, d.hangers, 1, 'Every main'),
    ticks: { along: crossAt, across: mainsAt },
    note: 'Grid lines in inches: cross tees from the left edge, mains from the top edge.',
    along: 'along the mains',
  }
}

export const GENERATORS: Record<string, Generator> = {
  parallel_open_cell: {
    id: 'parallel_open_cell',
    label: 'Parallel Open Cell (factory cut)',
    description: 'A perimeter frame with a grid of members inside, at uneven on-centre spacing, shipped as finished pieces. '
      + 'Mains run the long way between the frame\'s inside faces; cross members are cut between main faces; every run longer than maxPiece is split into equal pieces. '
      + 'One SKU per distinct piece (mitred ends are their own SKU). Rectangular islands, one area each.',
    rules: [
      'A perimeter frame with a grid of members inside, at uneven on-centre spacing, shipped as finished factory pieces.',
      'Every island is a rectangle, laid out on its own, measured from its outside edges.',
      'Mains run the long way, between the frame\'s inside faces. Cross members run between the main faces, unless members meet another way.',
      'The frame runs full length along the mains. Its ends sit between the frame mains. With a mitred frame both end pieces of a frame run are mitred.',
      'A run longer than the longest factory piece is split, in equal pieces (centred) or full pieces from the start.',
      'One SKU per distinct finished piece: family, length and mitred ends. A seam is where two pieces of a run meet.',
      'Hangers go along every main and frame main, evenly spaced, no farther apart than the hanger spacing.',
    ],
    schema: OPEN_CELL_SCHEMA,
    families: ['Frame main', 'Frame end', 'Main', 'Cross'],
    look: {
      'Frame main': { style: 'frame', legend: 'Frame' }, 'Frame end': { style: 'frame', legend: 'Frame' },
      Main: { style: 'main', legend: 'Mains' }, Cross: { style: 'cross', legend: 'Cross members' },
    },
    generate: openCell,
    typical: openCellTypical,
    facts: openCellFacts,
  },
  linear_baffle: {
    id: 'linear_baffle',
    label: 'Linear baffles',
    description: 'Parallel baffles at one on-centre spacing, centred across the island (or from a first centreline), each line cut into factory pieces. '
      + 'Every piece hangs on its own hangers. One SKU per distinct piece length. Rectangular islands, one area each.',
    rules: [
      'Parallel baffle lines at one on-centre spacing, run the island\'s length.',
      'Lines are centred across the island so both edge margins match, unless a first centreline is given.',
      'Each line stops short of both ends by the end clearance.',
      'A line longer than the longest factory piece is split, in equal pieces (centred) or full pieces from the start. Each joint is a splice.',
      'Every piece hangs on its own: at least two hangers, evenly spaced, no farther apart than the hanger spacing.',
      'With end caps, both ends of every line get one.',
    ],
    schema: BAFFLE_SCHEMA,
    families: ['Baffle'],
    look: { Baffle: { style: 'main', legend: 'Baffles' } },
    generate: linearBaffle,
    typical: (v) => ({ length: numOf(v, 'length') ?? 240, width: numOf(v, 'width') ?? 120 }),
    facts: baffleFacts,
  },
  plank_slat: {
    id: 'plank_slat',
    label: 'Linear planks on carriers',
    description: 'Planks side by side with a reveal, clipped to carriers that run across them. Rows are full planks with ripped rows at the edges; '
      + 'end joints are staggered row to row. One SKU per distinct plank length and rip. Rectangular islands, one area each.',
    rules: [
      'Planks run the island\'s length, side by side with a reveal between them.',
      'Full rows fill the width; what is left is ripped, split equally at both edges (centred) or last. No ripped row is narrower than half a plank.',
      'A row longer than the longest plank is made of full planks, each row starting a stagger into a plank from the row before.',
      'Carriers run across the planks, evenly spaced, no farther apart than the carrier spacing. Every row is clipped to every carrier.',
      'Hangers go along every carrier, evenly spaced, no farther apart than the hanger spacing.',
      'With perimeter trim, trim runs the four edges in full lengths from the corner.',
    ],
    schema: PLANK_SCHEMA,
    families: ['Plank', 'Plank ripped', 'Carrier', 'Trim'],
    look: {
      Plank: { style: 'main', legend: 'Planks' }, 'Plank ripped': { style: 'cross', legend: 'Ripped planks' },
      Carrier: { style: 'over', legend: 'Carriers (above)' }, Trim: { style: 'frame', legend: 'Trim' },
    },
    generate: plankSlat,
    typical: (v) => ({ length: numOf(v, 'length') ?? 240, width: numOf(v, 'width') ?? 100 }),
    facts: plankFacts,
  },
  panel_grid: {
    id: 'panel_grid',
    label: 'Lay-in panels in a tee grid',
    description: 'An exposed tee grid with lay-in panels: mains at the panel width, cross tees between them, wall angle around the edge. '
      + 'Border panels are equal at both edges (centred) or cut last. Panels count each; tees and wall angle by length. Rectangular rooms, one area each.',
    rules: [
      'Mains run the room\'s length at the across module; cross tees run between mains at the along module.',
      'The grid is centred so both border rows match and none is less than half a panel, or laid from the top left corner with the cut last.',
      'Mains are bought in main tee lengths, joined end to end from the start; the last is cut. Each joint is a splice.',
      'A cross tee in a border bay is cut to the border and rests on the wall angle.',
      'Every grid cell holds one panel: full where both sides are a module, cut otherwise.',
      'Wall angle runs the four edges. Hanger wires go along every main, no farther apart than the wire spacing.',
    ],
    schema: PANEL_SCHEMA,
    families: ['Main tee', 'Cross tee', 'Cross tee cut', 'Wall angle', 'Panel', 'Panel cut'],
    look: {
      'Main tee': { style: 'main', legend: 'Main tees' }, 'Cross tee': { style: 'cross', legend: 'Cross tees' }, 'Cross tee cut': { style: 'cross', legend: 'Cross tees' },
      'Wall angle': { style: 'frame', legend: 'Wall angle' }, Panel: { style: 'panel', legend: 'Panels' }, 'Panel cut': { style: 'cut', legend: 'Cut panels' },
    },
    generate: panelGrid,
    typical: (v) => ({ length: numOf(v, 'length') ?? 220, width: numOf(v, 'width') ?? 170 }),
    facts: panelFacts,
  },
}

/** The 700 Bay St. primitive, as an agent would save it: the worked example. */
export const OPEN_CELL_EXAMPLE = {
  name: 'Parallel Open Cell 6x2',
  generator: 'parallel_open_cell',
  description: 'Maxxit AERO:Form Parallel Open Cell, 6"x2" members, factory cut.',
  parameters: {
    memberWidth: { default: 2 },
    memberDepth: { default: 6 },
    frame: { default: 'mitred' },
    maxPiece: { default: 120 },
  },
}

/** One worked example a generator, for describe_primitive. */
export const PRIMITIVE_EXAMPLES: Record<string, Record<string, unknown>> = {
  parallel_open_cell: OPEN_CELL_EXAMPLE,
  linear_baffle: {
    name: 'Linear baffle 1x12 at 12 OC', generator: 'linear_baffle', description: '1" x 12" baffles at 12" on centre, 12\' factory pieces.',
    parameters: { baffleThickness: { default: 1 }, baffleHeight: { default: 12 }, spacing: { default: 12 }, maxPiece: { default: 144 } },
  },
  plank_slat: {
    name: 'Linear plank 6in on carriers', generator: 'plank_slat', description: '6" planks with a 1/2" reveal, 8\' lengths, half stagger, carriers 48" max.',
    parameters: { plankWidth: { default: 6 }, gap: { default: 0.5 }, maxPiece: { default: 96 }, stagger: { default: 'half' }, carrierSpacing: { default: 48 } },
  },
  panel_grid: {
    name: 'Lay-in 2x4 tee grid', generator: 'panel_grid', description: '24" x 48" lay-in panels in 15/16" exposed tee, centred, wires 48" on the mains.',
    parameters: { moduleAlong: { default: 24 }, moduleAcross: { default: 48 }, layout: { default: 'centred' } },
  },
}

// ---------------------------------------------------------------------------
// Checking a definition
// ---------------------------------------------------------------------------

export type PrimitiveCheck =
  | { ok: true; definition: PrimitiveDefinition; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] }

/**
 * Check a definition an agent sent. `parameters` may be a list of params or a
 * map from key to {default, required, label, help}; anything left out comes
 * from the generator. Every refusal names the field and says what to change.
 */
export function checkPrimitiveDefinition(raw: unknown): PrimitiveCheck {
  const errors: string[] = []
  const warnings: string[] = []
  let input = raw
  if (typeof input === 'string') { try { input = JSON.parse(input) } catch { return { ok: false, errors: ['definition: not valid JSON'], warnings } } }
  if (!isRecord(input)) return { ok: false, errors: ['definition: an object with name, generator and parameters'], warnings }
  const name = typeof input['name'] === 'string' ? input['name'].trim() : ''
  if (name === '') errors.push('name: required, e.g. "Parallel Open Cell 6x2"')
  const genId = typeof input['generator'] === 'string' ? input['generator'].trim() : isRecord(input['generator']) && typeof input['generator']['kind'] === 'string' ? input['generator']['kind'] : ''
  const gen = GENERATORS[genId]
  if (gen === undefined) {
    errors.push(`generator: "${genId}" is not one REDBEAM has (generators: ${Object.keys(GENERATORS).join(', ')})`)
    return { ok: false, errors, warnings }
  }
  const sent = new Map<string, Record<string, unknown>>()
  const pr = input['parameters']
  if (Array.isArray(pr)) {
    pr.forEach((p, i) => {
      if (!isRecord(p) || typeof p['key'] !== 'string') { errors.push(`parameters[${i}]: give {key, default?, required?, label?}`); return }
      sent.set(p['key'], p)
    })
  } else if (isRecord(pr)) {
    for (const [k, v] of Object.entries(pr)) sent.set(k, isRecord(v) ? { ...v, key: k } : { key: k, default: v })
  } else if (pr !== undefined) {
    errors.push('parameters: a list of {key, default, ...} or a map {key: {default, ...}}')
  }
  const known = new Map(gen.schema.map((p) => [p.key, p]))
  for (const k of sent.keys()) {
    if (!known.has(k)) errors.push(`parameters.${k}: not a parameter of ${gen.id} (its parameters: ${gen.schema.map((p) => p.key).join(', ')})`)
  }
  const parameters: PrimitiveParam[] = gen.schema.map((base) => {
    const s = sent.get(base.key)
    if (s === undefined) return { ...base }
    if (s['kind'] !== undefined && s['kind'] !== base.kind) errors.push(`parameters.${base.key}.kind: ${gen.id} reads it as ${base.kind}, not ${String(s['kind'])}`)
    const out: PrimitiveParam = { ...base }
    if (typeof s['label'] === 'string' && s['label'].trim() !== '') out.label = s['label'].trim()
    if (typeof s['help'] === 'string') out.help = s['help']
    if (typeof s['required'] === 'boolean') out.required = s['required'] || base.required === true
    if (typeof s['perArea'] === 'boolean') out.perArea = s['perArea']
    if (s['unit'] !== undefined) {
      if (typeof s['unit'] === 'string' && isLengthUnit(s['unit'])) out.unit = s['unit'] as LengthUnit
      else errors.push(`parameters.${base.key}.unit: "${String(s['unit'])}" is not one of in, ft, mm, cm, m`)
    }
    if ('default' in s) {
      const parsed = parseValue(out, s['default'], `parameters.${base.key}.default`)
      if ('error' in parsed) errors.push(parsed.error)
      else out.default = s['default']
    }
    return out
  })
  if (errors.length > 0) return { ok: false, errors, warnings }
  const id = typeof input['id'] === 'string' && input['id'].trim() !== '' ? slugOf(input['id']) : slugOf(name)
  return {
    ok: true,
    warnings,
    definition: {
      version: 1, id, name, primitiveVersion: typeof input['primitiveVersion'] === 'number' ? input['primitiveVersion'] : 0,
      generator: gen.id, parameters,
      ...(typeof input['description'] === 'string' ? { description: input['description'] } : {}),
      status: input['status'] === 'approved' ? 'approved' : 'draft',
      ...(typeof input['source'] === 'string' ? { source: input['source'] } : {}),
      ...(typeof input['savedAt'] === 'string' ? { savedAt: input['savedAt'] } : {}),
      ...(typeof input['approvedBy'] === 'string' ? { approvedBy: input['approvedBy'] } : {}),
      ...(typeof input['approvedAt'] === 'string' ? { approvedAt: input['approvedAt'] } : {}),
    },
  }
}

/** Whether two definitions lay out the same: name, generator and schema (not status or dates). */
export function sameDefinition(a: PrimitiveDefinition, b: PrimitiveDefinition): boolean {
  const key = (d: PrimitiveDefinition) => JSON.stringify({ n: d.name, g: d.generator, p: d.parameters, d: d.description ?? '' })
  return key(a) === key(b)
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

function inches(v: unknown, unit: LengthUnit): number | null {
  const f = lengthToFeet(v, unit)
  return f === null ? null : f * 12
}

const CHOICE_ALIAS: Record<string, string> = {
  centered: 'centred', center: 'centred', centre: 'centred', mitered: 'mitred', miter: 'mitred', mitre: 'mitred', butt: 'square',
}

function parseValue(p: PrimitiveParam, v: unknown, where: string): { value: Values[string] } | { error: string } {
  const unit = p.unit ?? 'in'
  if (v === null && (p.kind === 'angle' || !p.required)) return { value: null }
  switch (p.kind) {
    case 'measure': {
      const x = inches(v, unit)
      if (x === null) return { error: `${where}: "${String(v)}" is not a length (a number in ${unit}, or text like "10'" or "8 7/8")` }
      if (x < 0) return { error: `${where}: must not be negative` }
      return { value: x }
    }
    case 'measures': {
      const list = typeof v === 'string' ? v.split(/[,;]/).map((s) => s.trim()).filter((s) => s !== '') : v
      if (!Array.isArray(list)) return { error: `${where}: a list of lengths, e.g. [8.875, 42.75]` }
      const out: number[] = []
      for (let i = 0; i < list.length; i++) {
        const x = inches(list[i], unit)
        if (x === null) return { error: `${where}[${i}]: "${String(list[i])}" is not a length` }
        out.push(x)
      }
      return { value: out }
    }
    case 'choice': {
      const t = typeof v === 'string' ? v.trim().toLowerCase().replace(/[_-]+/g, ' ') : ''
      const s = CHOICE_ALIAS[t] ?? t
      const hit = (p.choices ?? []).find((c) => c === s)
      if (hit === undefined) return { error: `${where}: "${String(v)}" is not one of ${(p.choices ?? []).join(', ')}` }
      return { value: hit }
    }
    case 'bool':
      if (typeof v !== 'boolean') return { error: `${where}: true or false` }
      return { value: v }
    case 'angle':
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/°/g, '')) : NaN
      if (!Number.isFinite(n)) return { error: `${where}: a number${p.kind === 'angle' ? ' of degrees' : ''}` }
      return { value: n }
    }
  }
}

/** Area keys a scope's areas may carry beyond the schema: none. */
export function resolveValues(
  def: PrimitiveDefinition, scopeValues: Record<string, unknown>, areaValues: Record<string, unknown> | undefined, areaLabel: string,
): { values: Values; errors: string[] } {
  const errors: string[] = []
  const values: Values = {}
  const keys = new Set(def.parameters.map((p) => p.key))
  for (const k of Object.keys(scopeValues)) if (!keys.has(k)) errors.push(`parameters.${k}: not a parameter of ${def.name} (its parameters: ${[...keys].join(', ')})`)
  for (const k of Object.keys(areaValues ?? {})) if (!keys.has(k)) errors.push(`area ${areaLabel}.${k}: not a parameter of ${def.name}`)
  for (const p of def.parameters) {
    const fromArea = areaValues !== undefined && areaValues[p.key] !== undefined && areaValues[p.key] !== null && p.perArea !== false
    if (areaValues !== undefined && areaValues[p.key] !== undefined && p.perArea === false) errors.push(`area ${areaLabel}.${p.key}: is one value for the whole scope; set it in parameters`)
    const raw = fromArea ? areaValues![p.key] : scopeValues[p.key] !== undefined && scopeValues[p.key] !== null ? scopeValues[p.key] : p.default
    const where = fromArea ? `area ${areaLabel}.${p.key}` : `parameters.${p.key}`
    if (raw === undefined || raw === null) {
      if (p.required === true) errors.push(`${where}: required${p.help !== undefined ? ` (${p.help})` : ''}`)
      values[p.key] = null
      continue
    }
    const parsed = parseValue(p, raw, where)
    if ('error' in parsed) errors.push(parsed.error)
    else values[p.key] = parsed.value
  }
  return { values, errors }
}

// ---------------------------------------------------------------------------
// Layout, per area
// ---------------------------------------------------------------------------

export interface PrimitiveGroup {
  pageId: string
  markupId: string
  /** Rings in PDF points, y down. */
  region: Region
  direction: Point
  feetPerPoint: number
  /** False when no direction was stated anywhere: mainsDirection or 0 decides. */
  directionStated?: boolean
}

export interface PrimitiveSkuLine {
  sku: string
  family: string
  count: number
  lengthInches: number
  /** 0 for a panel: panels count each. */
  linearFeet: number
  mitres: number
  panel?: boolean
}

export interface PrimitiveAreaResult {
  markupId: string
  pageId: string
  drawn: { length: number; width: number }
  used: { length: number; width: number }
  overrides: string[]
  pieces: number
  skus: Record<string, number>
}

export interface PrimitiveShape { pageId: string; points: Point[]; family: string }

export interface PrimitiveLayout {
  skus: PrimitiveSkuLine[]
  hardware: GenHardware[]
  areas: PrimitiveAreaResult[]
  shapes: PrimitiveShape[]
  blockers: string[]
  warnings: string[]
  totalPieces: number
  totalLinearFeet: number
}

export function layoutPrimitive(prim: ScopePrimitive, groups: readonly PrimitiveGroup[], labelOf: (markupId: string) => string = (id) => id): PrimitiveLayout {
  const out: PrimitiveLayout = { skus: [], hardware: [], areas: [], shapes: [], blockers: [], warnings: [], totalPieces: 0, totalLinearFeet: 0 }
  const def = prim.definition
  const gen = GENERATORS[def.generator]
  if (gen === undefined) { out.blockers.push(`the primitive's generator "${def.generator}" is not in this build of REDBEAM: update REDBEAM`); return out }
  const skus = new Map<string, PrimitiveSkuLine>()
  const hw = new Map<string, GenHardware>()
  for (const k of Object.keys(prim.areas ?? {})) {
    if (!groups.some((g) => g.markupId === k)) out.warnings.push(`areaParameters for ${k}: no area of this scope has that id; nothing reads it`)
  }
  for (const g of groups) {
    const label = labelOf(g.markupId)
    const { values, errors } = resolveValues(def, prim.parameters, prim.areas?.[g.markupId], label)
    if (errors.length > 0) { out.blockers.push(...errors); continue }
    // The frame: along with the mains, left to right (or top to bottom); across, top to bottom (or left to right).
    let u: Point
    const angle = values['mainsDirection']
    if (typeof angle === 'number') u = { x: Math.cos(angle * Math.PI / 180), y: Math.sin(angle * Math.PI / 180) }
    else if (g.directionStated === false) u = { x: 1, y: 0 }
    else {
      const d = Math.hypot(g.direction.x, g.direction.y)
      u = d > 0 ? { x: g.direction.x / d, y: g.direction.y / d } : { x: 1, y: 0 }
    }
    if (u.x < -1e-9 || (Math.abs(u.x) <= 1e-9 && u.y < 0)) u = { x: -u.x, y: -u.y }
    let n: Point = { x: -u.y, y: u.x }
    if (n.y < -1e-9 || (Math.abs(n.y) <= 1e-9 && n.x < 0)) n = { x: -n.x, y: -n.y }
    const k = g.feetPerPoint * 12
    let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity
    for (const ring of g.region) for (const p of ring) {
      const a = (p.x * u.x + p.y * u.y) * k, c = (p.x * n.x + p.y * n.y) * k
      minA = Math.min(minA, a); maxA = Math.max(maxA, a); minC = Math.min(minC, c); maxC = Math.max(maxC, c)
    }
    if (!Number.isFinite(minA)) continue
    const drawnL = maxA - minA, drawnW = maxC - minC
    const area = regionArea(g.region) * k * k
    if (g.region.filter((r) => r.length >= 3).length !== 1 || Math.abs(area - drawnL * drawnW) > 0.01 * drawnL * drawnW) {
      out.blockers.push(`area ${label}: is not a rectangle square to the mains (${def.name} lays out rectangular islands: draw one area per island, along the mains direction, with no cutouts)`)
      continue
    }
    const round = (x: number) => { const s = values['sizeRounding']; return typeof s === 'number' && s > 0 ? Math.round(x / s) * s : x }
    const L = typeof values['length'] === 'number' ? values['length'] : round(drawnL)
    const W = typeof values['width'] === 'number' ? values['width'] : round(drawnW)
    for (const [key, used, drawn] of [['length', L, drawnL], ['width', W, drawnW]] as const) {
      if (Math.abs(used - drawn) > Math.max(2, drawn * 0.03)) out.warnings.push(`area ${label}: ${key} ${formatPieceLength(used)} is ${formatPieceLength(Math.abs(used - drawn))} off the drawn ${formatPieceLength(drawn)}`)
    }
    const made = gen.generate(values, L, W)
    if ('errors' in made) { out.blockers.push(...made.errors.map((e) => `area ${label}: ${e}`)); continue }
    const counts: Record<string, number> = {}
    for (const p of made.pieces) {
      const line = skus.get(p.sku) ?? { sku: p.sku, family: p.family, count: 0, lengthInches: r2(p.length), linearFeet: 0, mitres: p.mitres, ...(p.kind === 'panel' ? { panel: true } : {}) }
      line.count++
      skus.set(p.sku, line)
      counts[p.sku] = (counts[p.sku] ?? 0) + 1
      const [a0, a1, c0, c1] = p.rect
      const at = (a: number, c: number): Point => {
        const A = (minA + a) / k, C = (minC + c) / k
        return { x: u.x * A + n.x * C, y: u.y * A + n.y * C }
      }
      out.shapes.push({ pageId: g.pageId, family: p.family, points: [at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)] })
    }
    for (const h of made.hardware) {
      const cur = hw.get(h.key)
      if (cur === undefined) hw.set(h.key, { ...h })
      else cur.qty += h.qty
    }
    out.areas.push({
      markupId: g.markupId, pageId: g.pageId,
      drawn: { length: r2(drawnL), width: r2(drawnW) }, used: { length: r2(L), width: r2(W) },
      overrides: Object.keys(prim.areas?.[g.markupId] ?? {}), pieces: made.pieces.length, skus: counts,
    })
  }
  const order = (f: string) => { const i = gen.families.indexOf(f); return i < 0 ? 99 : i }
  out.skus = [...skus.values()]
    .map((s) => ({ ...s, linearFeet: s.panel === true ? 0 : r2(s.count * s.lengthInches / 12) }))
    .sort((a, b) => order(a.family) - order(b.family) || b.lengthInches - a.lengthInches || a.mitres - b.mitres)
  out.hardware = [...hw.values()]
  out.totalPieces = out.skus.reduce((s, x) => s + x.count, 0)
  out.totalLinearFeet = r2(out.skus.reduce((s, x) => s + x.linearFeet, 0))
  return out
}

/** The primitive on a scope's specification, or null. Never throws. */
export function readScopePrimitive(specs: Record<string, unknown>): ScopePrimitive | { error: string } | null {
  let v = specs[PRIMITIVE_KEY]
  if (v === undefined || v === null) return null
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return { error: 'the primitive on this scope is not valid JSON' } } }
  if (!isRecord(v)) return { error: 'the primitive on this scope is not an object' }
  const check = checkPrimitiveDefinition(v['definition'])
  if (!check.ok) return { error: `the primitive: ${check.errors.join('; ')}` }
  const params = isRecord(v['parameters']) ? v['parameters'] : {}
  const areas: Record<string, Record<string, unknown>> = {}
  if (isRecord(v['areas'])) for (const [k, a] of Object.entries(v['areas'])) if (isRecord(a)) areas[k] = a
  return { definition: { ...check.definition, primitiveVersion: (v['definition'] as Record<string, unknown>)['primitiveVersion'] as number ?? 0 }, parameters: params, areas }
}

/** A generator's schema and rules, for describe_primitive. */
export function describeGenerator(id: string): Record<string, unknown> | null {
  const g = GENERATORS[id]
  if (g === undefined) return null
  return {
    generator: g.id, label: g.label, summary: g.description, rules: g.rules,
    parameters: g.schema.map((p) => ({
      key: p.key, label: p.label, kind: p.kind, ...(p.unit !== undefined ? { unit: p.unit } : { ...(p.kind === 'measure' || p.kind === 'measures' ? { unit: 'in' } : {}) }),
      ...(p.choices !== undefined ? { choices: p.choices } : {}), ...(p.default !== undefined && p.default !== null ? { default: p.default } : {}),
      ...(p.required === true ? { required: true } : {}), ...(p.help !== undefined ? { help: p.help } : {}),
      ...(p.group !== undefined ? { group: p.group } : {}),
    })),
  }
}

// ---------------------------------------------------------------------------
// One island drawn out, for the viewer
// ---------------------------------------------------------------------------

export interface PrimitiveDrawing {
  /** Outside size used, inches. */
  length: number
  width: number
  values: Values
  pieces: GenPiece[]
  hardware: GenHardware[]
  hangers: Array<[number, number]>
  /** Interior seams, [along, across] at the joint's centre. */
  seams: Array<[number, number]>
  errors: string[]
}

/**
 * One island of a primitive, generated in its own frame (inches, along the
 * mains then across), so the viewer can draw it and size its components.
 * `areaId` takes that area's overrides; `size` is its outside size, else the
 * stated length and width, else a size that holds every centreline.
 */
export function drawPrimitiveArea(prim: ScopePrimitive, areaId: string | null, size?: { length: number; width: number }): PrimitiveDrawing {
  const empty = (errors: string[], length = 0, width = 0): PrimitiveDrawing => ({ length, width, values: {}, pieces: [], hardware: [], hangers: [], seams: [], errors })
  const gen = GENERATORS[prim.definition.generator]
  if (gen === undefined) return empty([`generator: ${prim.definition.generator} is not one REDBEAM has`])
  const { values, errors } = resolveValues(prim.definition, prim.parameters, areaId === null ? undefined : prim.areas?.[areaId], areaId ?? 'typical')
  if (errors.length > 0) return { ...empty(errors), values }
  const typical = gen.typical(values)
  const L = size?.length ?? typical.length
  const W = size?.width ?? typical.width
  const made = gen.generate(values, L, W)
  if ('errors' in made) return { ...empty(made.errors, L, W), values }
  // A seam is where one piece of a run ends and the next starts.
  const seams: Array<[number, number]> = []
  const ends = new Map<string, number>()
  for (const p of made.pieces) {
    if (p.kind === 'panel') continue
    const [a0, a1, c0, c1] = p.rect
    const alongRun = a1 - a0 >= c1 - c0
    const k0 = alongRun ? `a:${(c0 + c1) / 2}:${a0}` : `c:${(a0 + a1) / 2}:${c0}`
    if (ends.has(k0)) seams.push(alongRun ? [a0, (c0 + c1) / 2] : [(a0 + a1) / 2, c0])
    ends.set(alongRun ? `a:${(c0 + c1) / 2}:${a1}` : `c:${(a0 + a1) / 2}:${c1}`, 1)
  }
  return { length: L, width: W, values, pieces: made.pieces, hardware: made.hardware, hangers: made.hangers ?? [], seams, errors: [] }
}
