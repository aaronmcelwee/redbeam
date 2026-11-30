/**
 * Sorting a PDF's Bluebeam takeoff into scopes, in bulk.
 *
 * Aaron, 2026-11-30: "promoting all markups with a certain color of a certain
 * type or with a certain label, promoting all of them into a single scope …
 * a human interface for this as well", and then: look at Bluebeam
 * interoperability as a whole. The design he approved
 * (https://claude.ai/artifact/7vjr59YfxkAvf5hUdSr3Mt):
 *
 * - The PDF's Bluebeam markups are grouped the way Bluebeam's Markups list
 *   groups them: by subject and label first, or by colour, layer, author or
 *   type. Filters narrow the list.
 * - A group of measurements goes into a new scope named after it, or the
 *   existing scope with that name. A group of plain shapes (not measurements)
 *   stays a Bluebeam markup unless somebody chooses a scope for it: coloured
 *   boxes marking spec sections are not takeoff.
 * - The whole sort is one undo step, on every sheet, for a person and an
 *   agent alike (the agent's `sort_bluebeam_markups` calls the same code).
 *
 * Pure: the Workspace hands in what the store holds and applies the plan.
 */

/** What a markup carries in `content` when it stands for another app's annotation. */
export interface ImportedContent {
  subtype?: string
  subject?: string
  label?: string
  author?: string
  color?: string | null
  layer?: string
  measured?: boolean
  /** A plain shape's true outline, for making it takeoff (`annot` markups only). */
  outline?: { kind: 'area' | 'polyline', rings: Array<Array<{ x: number, y: number }>> }
  adopted?: { nm: string }
  annot?: { color?: string | null }
}

/** One markup the sort can move: pending Bluebeam takeoff, or a plain Bluebeam shape. */
export interface SortItem {
  id: string
  pageId: string
  /** Zero-based sheet, for "on 3 sheets" and the sheet filter. */
  page: number
  /** What it is now: pending takeoff ('area' | 'polyline' | 'count'), or a held shape ('annot'). */
  kind: string
  subject: string
  label: string
  color: string
  layer: string
  author: string
  measured: boolean
  /** Its quantity in feet, square feet or each, when its sheet has a scale. */
  quantity: number | null
}

export type GroupBy = 'subject' | 'colour' | 'layer' | 'author' | 'type'

/** What the group is, as takeoff: the kind its markups count as. */
export type TakeoffKind = 'area' | 'polyline' | 'count'

export interface SortFilter {
  types?: readonly string[]
  colours?: readonly string[]
  layers?: readonly string[]
  pages?: readonly number[]
}

export interface SortGroup {
  /** Stable for the same grouping: what the panel and an agent name a group by. */
  key: string
  name: string
  /** The colour most of it is drawn in. */
  color: string
  /** "Area measurement", "Count", "Rectangle", … */
  typeName: string
  /** What its markups become as takeoff; null when they are a mix that cannot share a scope type. */
  takeoff: TakeoffKind | null
  measured: boolean
  ids: string[]
  sheets: number
  /** Summed where every markup has a quantity; null otherwise. */
  quantity: number | null
  unit: 'sf' | 'ft' | 'ea'
}

const DEFAULT_COLOUR = '#8a929c'

/** The kind a markup is takeoff as: its own, or a plain shape's outline. */
export function takeoffKindOf(kind: string, subtype: string): TakeoffKind | null {
  if (kind === 'area' || kind === 'polyline' || kind === 'count') return kind
  if (kind !== 'annot') return null
  if (subtype === 'Square' || subtype === 'Polygon') return 'area'
  if (subtype === 'PolyLine' || subtype === 'Line' || subtype === 'Ink') return 'polyline'
  if (subtype === 'Circle') return 'count'
  return null
}

/** Bluebeam's own word for a markup, as its Markups list shows it. */
export function typeNameOf(item: Pick<SortItem, 'kind' | 'subject' | 'measured'>, subtype = ''): string {
  if (item.kind === 'count') return 'Count'
  if (item.kind === 'area') return 'Area measurement'
  if (item.kind === 'polyline') return 'Length measurement'
  const names: Record<string, string> = {
    Square: 'Rectangle', Polygon: 'Polygon', PolyLine: 'Polyline', Line: 'Line', Circle: 'Ellipse', Ink: 'Pen',
  }
  return names[subtype] ?? (item.subject || 'Shape')
}

/** The markups of a PDF the sort tool can move: pending Bluebeam takeoff and plain Bluebeam shapes. */
export function sortItemsOf(
  rows: ReadonlyArray<{ id: string, pageId: string, kind: string, reviewState?: string | null, scopeId?: string | null, content?: unknown }>,
  pageOf: (pageId: string) => number,
  quantityOf: (id: string) => number | null = () => null,
): Array<SortItem & { subtype: string }> {
  const out: Array<SortItem & { subtype: string }> = []
  for (const r of rows) {
    const c = (r.content ?? {}) as ImportedContent
    if (c.adopted === undefined || (r.scopeId ?? null) !== null) continue
    const subtype = c.subtype ?? ''
    if (r.kind === 'annot') {
      // Plain shapes only: clouds, text, arrows, stamps and dimensions are not takeoff in any scope.
      // A box or line keeps its true outline when it is read (a cloud, being no shape, has none);
      // a circle counts at its middle.
      if (c.measured !== false || takeoffKindOf('annot', subtype) === null) continue
      if (subtype === 'Circle' ? /cloud/i.test(c.subject ?? '') : c.outline === undefined) continue
    } else if (r.reviewState !== 'proposed') continue
    out.push({
      id: r.id, pageId: r.pageId, page: pageOf(r.pageId), kind: r.kind, subtype,
      subject: (c.subject ?? '').trim(), label: (c.label ?? '').trim(),
      color: (r.kind === 'annot' ? c.annot?.color ?? c.color : c.color) ?? DEFAULT_COLOUR,
      layer: (c.layer ?? '').trim(), author: (c.author ?? '').trim(),
      measured: r.kind !== 'annot', quantity: r.kind === 'annot' ? null : quantityOf(r.id),
    })
  }
  return out
}

function passes(item: SortItem & { subtype: string }, f: SortFilter): boolean {
  if (f.types !== undefined && f.types.length > 0 && !f.types.includes(typeNameOf(item, item.subtype))) return false
  if (f.colours !== undefined && f.colours.length > 0 && !f.colours.includes(item.color.toLowerCase())) return false
  if (f.layers !== undefined && f.layers.length > 0 && !f.layers.includes(item.layer)) return false
  if (f.pages !== undefined && f.pages.length > 0 && !f.pages.includes(item.page)) return false
  return true
}

/** A colour's name, near enough to say "the green rectangles". */
export function colourName(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (m === null) return hex
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => parseInt(h, 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max - min < 0.12) return l > 0.85 ? 'white' : l < 0.2 ? 'black' : 'grey'
  let h = 0
  if (max === r) h = ((g - b) / (max - min)) % 6
  else if (max === g) h = (b - r) / (max - min) + 2
  else h = (r - g) / (max - min) + 4
  h = (h * 60 + 360) % 360
  const names: Array<[number, string]> = [[15, 'red'], [45, 'orange'], [70, 'yellow'], [160, 'green'], [195, 'cyan'], [255, 'blue'], [290, 'purple'], [335, 'magenta'], [360, 'red']]
  return names.find(([top]) => h < top)![1]
}

/** The groups, largest first, each one key a person or an agent can name. */
export function groupItems(items: ReadonlyArray<SortItem & { subtype: string }>, by: GroupBy, filter: SortFilter = {}): SortGroup[] {
  const groups = new Map<string, Array<SortItem & { subtype: string }>>()
  for (const item of items) {
    if (!passes(item, filter)) continue
    const type = typeNameOf(item, item.subtype)
    const key = by === 'colour' ? `colour:${item.color.toLowerCase()}|${item.measured ? 'm' : 'p'}`
      : by === 'layer' ? `layer:${item.layer}|${item.measured ? 'm' : 'p'}`
        : by === 'author' ? `author:${item.author}|${item.measured ? 'm' : 'p'}`
          : by === 'type' ? `type:${type}`
            // Subject + label: what Revu's Markups list groups and summarises by.
            : `subject:${item.label.toLowerCase()}|${item.label === '' ? item.subject.toLowerCase() : ''}|${item.measured ? type : `${type}:${item.color.toLowerCase()}`}`
    const list = groups.get(key)
    if (list === undefined) groups.set(key, [item])
    else list.push(item)
  }
  const out: SortGroup[] = []
  for (const [key, list] of groups) {
    const first = list[0]!
    const colours = new Map<string, number>()
    for (const i of list) colours.set(i.color.toLowerCase(), (colours.get(i.color.toLowerCase()) ?? 0) + 1)
    const color = [...colours].sort((a, b) => b[1] - a[1])[0]![0]
    const kinds = new Set(list.map((i) => takeoffKindOf(i.kind, i.subtype)))
    const takeoff = kinds.size === 1 ? [...kinds][0] ?? null : null
    const types = new Set(list.map((i) => typeNameOf(i, i.subtype)))
    const typeName = types.size === 1 ? [...types][0]! : 'Mixed'
    const measured = list.every((i) => i.measured)
    const name = by === 'colour' ? `${colourName(color)[0]!.toUpperCase()}${colourName(color).slice(1)} ${measured ? 'measurements' : 'shapes'}`
      : by === 'layer' ? (first.layer === '' ? 'No layer' : first.layer)
        : by === 'author' ? (first.author === '' ? 'No author' : first.author)
          : by === 'type' ? typeName
            : first.label !== '' ? first.label
              : measured ? (first.subject || typeName)
                : `${typeName} (${colourName(color)})`
    const quantities = list.map((i) => i.quantity)
    const quantity = measured && takeoff !== null && quantities.every((q) => q !== null)
      ? (takeoff === 'count' ? list.length : quantities.reduce<number>((a, q) => a + (q ?? 0), 0))
      : takeoff === 'count' && measured ? list.length : null
    out.push({
      key, name, color, typeName, takeoff, measured, ids: list.map((i) => i.id),
      sheets: new Set(list.map((i) => i.page)).size, quantity,
      unit: takeoff === 'polyline' ? 'ft' : takeoff === 'count' ? 'ea' : 'sf',
    })
  }
  // Measurements first, then the most markups.
  return out.sort((a, b) => Number(b.measured) - Number(a.measured) || b.ids.length - a.ids.length || a.name.localeCompare(b.name))
}

/** Where a group goes. */
export type SortTarget =
  | { kind: 'new', label: string }
  | { kind: 'scope', scopeId: string }
  | { kind: 'pending' }
  | { kind: 'keep' }

/**
 * Where a group goes unless somebody says otherwise: a measurement group to
 * the scope that has its name, or a new one named after it; plain shapes stay
 * Bluebeam's (Aaron: circles and boxes are often just notes).
 */
export function defaultTarget(
  group: SortGroup,
  scopes: ReadonlyArray<{ id: string, label: string }>,
): SortTarget {
  if (!group.measured || group.takeoff === null) return { kind: 'keep' }
  const same = scopes.find((s) => s.label.trim().toLowerCase() === group.name.trim().toLowerCase())
  return same === undefined ? { kind: 'new', label: group.name } : { kind: 'scope', scopeId: same.id }
}

/** The scope type a takeoff kind is counted by. */
export function scopeTypeFor(kind: TakeoffKind): 'area' | 'linear' | 'count' {
  return kind === 'polyline' ? 'linear' : kind
}

/** Quantity as Revu would show it: "3,842 sf", "412 ft", "8 ea". */
export function quantityLabel(g: Pick<SortGroup, 'quantity' | 'unit'>): string {
  if (g.quantity === null) return ''
  return `${Math.round(g.quantity).toLocaleString('en-US')} ${g.unit}`
}

/** What a sort will do, in a sentence: "Bring in 4 groups (22 markups)". */
export function sortSummary(
  groups: ReadonlyArray<SortGroup>,
  targets: ReadonlyMap<string, SortTarget>,
): { groups: number, markups: number } {
  let n = 0, m = 0
  for (const g of groups) {
    const t = targets.get(g.key)
    if (t === undefined || t.kind === 'pending' || t.kind === 'keep') continue
    n++; m += g.ids.length
  }
  return { groups: n, markups: m }
}
