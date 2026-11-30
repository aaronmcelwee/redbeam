import { describe, expect, it } from 'vitest'
import { colourName, defaultTarget, groupItems, sortItemsOf, sortSummary, takeoffKindOf, type SortTarget } from './bluebeamSort.js'

const adopted = { nm: 'X' }
const row = (id: string, page: number, kind: string, content: Record<string, unknown>, reviewState = kind === 'annot' ? 'accepted' : 'proposed') => ({
  id, pageId: `p${page}`, kind, reviewState, scopeId: null, content: { adopted, ...content },
})
/** The test set the design was drawn on: Kenneth's RCP takeoff. */
const rows = [
  ...[0, 1, 2, 3].map((i) => row(`act${i}`, 4, 'area', { subtype: 'Polygon', subject: 'Area Measurement', label: 'ACT-1 2x2 lay-in', color: '#0080bf', measured: true })),
  ...[0, 1, 2, 3].map((i) => row(`act${i}b`, 5, 'area', { subtype: 'Polygon', subject: 'Area Measurement', label: 'ACT-1 2x2 lay-in', color: '#0080bf', measured: true })),
  row('wd', 4, 'area', { subtype: 'Polygon', subject: 'Area Measurement', label: 'WD-2 wood baffle', color: '#ff8000', measured: true }),
  ...[0, 1, 2].map((i) => row(`cnt${i}`, 4, 'count', { subtype: 'Circle', subject: 'Count Measurement', label: '', color: '#ff0000', measured: true })),
  ...[0, 1].map((i) => row(`box${i}`, 4, 'annot', { subtype: 'Square', subject: 'Rectangle', label: '', color: '#33b333', measured: false, annot: { color: '#33b333' }, layer: 'Spec sections', outline: { kind: 'area', rings: [] } })),
  row('cloud', 4, 'annot', { subtype: 'Polygon', subject: 'Cloud', color: '#ff0000', measured: false, annot: { color: '#ff0000' } }),
  row('text', 4, 'annot', { subtype: 'FreeText', subject: 'Text Box', measured: false }),
  // Already in a scope: not the sort's business.
  { ...row('scoped', 4, 'area', { subtype: 'Polygon', label: 'ACT-1 2x2 lay-in', measured: true }, 'accepted'), scopeId: 's1' },
  // Drawn here, not imported.
  { id: 'mine', pageId: 'p4', kind: 'area', reviewState: 'accepted', scopeId: null, content: {} },
]
const items = sortItemsOf(rows, (p) => Number(p.slice(1)), (id) => id.startsWith('act') ? 100 : id === 'wd' ? 50 : null)

describe('Bluebeam sort', () => {
  it('takes pending takeoff and plain shapes, never clouds or text', () => {
    expect(items.map((i) => i.id)).toEqual(['act0', 'act1', 'act2', 'act3', 'act0b', 'act1b', 'act2b', 'act3b', 'wd', 'cnt0', 'cnt1', 'cnt2', 'box0', 'box1'])
  })

  it('groups by subject and label, measurements first, with totals Revu would show', () => {
    const g = groupItems(items, 'subject')
    expect(g.map((x) => [x.name, x.ids.length, x.sheets, x.quantity, x.measured])).toEqual([
      ['ACT-1 2x2 lay-in', 8, 2, 800, true],
      ['Count Measurement', 3, 1, 3, true],
      ['WD-2 wood baffle', 1, 1, 50, true],
      ['Rectangle (green)', 2, 1, null, false],
    ])
    expect(g[0]!.takeoff).toBe('area')
    expect(g[1]!.unit).toBe('ea')
  })

  it('groups by colour, layer, and filters by type and sheet', () => {
    expect(groupItems(items, 'colour').map((x) => x.name)).toContain('Green shapes')
    expect(groupItems(items, 'layer').find((x) => x.name === 'Spec sections')?.ids).toEqual(['box0', 'box1'])
    expect(groupItems(items, 'subject', { types: ['Count'] }).map((x) => x.name)).toEqual(['Count Measurement'])
    expect(groupItems(items, 'subject', { pages: [5] }).map((x) => [x.name, x.ids.length])).toEqual([['ACT-1 2x2 lay-in', 4]])
  })

  it('measurements go to the scope with their name, or a new one; plain shapes stay Bluebeam\'s', () => {
    const g = groupItems(items, 'subject')
    const scopes = [{ id: 's9', label: 'act-1 2x2 LAY-IN' }]
    expect(defaultTarget(g[0]!, scopes)).toEqual({ kind: 'scope', scopeId: 's9' })
    expect(defaultTarget(g[2]!, scopes)).toEqual({ kind: 'new', label: 'WD-2 wood baffle' })
    expect(defaultTarget(g[3]!, scopes)).toEqual({ kind: 'keep' })
    const targets = new Map<string, SortTarget>(g.map((x) => [x.key, defaultTarget(x, scopes)]))
    expect(sortSummary(g, targets)).toEqual({ groups: 3, markups: 12 })
  })

  it('knows what a plain shape is as takeoff, and names colours', () => {
    expect(takeoffKindOf('annot', 'Square')).toBe('area')
    expect(takeoffKindOf('annot', 'PolyLine')).toBe('polyline')
    expect(takeoffKindOf('annot', 'FreeText')).toBeNull()
    expect(colourName('#33b333')).toBe('green')
    expect(colourName('#0080bf')).toBe('blue')
    expect(colourName('#ff8000')).toBe('orange')
    expect(colourName('#ff00ff')).toBe('magenta')
  })
})
