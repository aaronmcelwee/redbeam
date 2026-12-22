import { describe, expect, it } from 'vitest'
import { DIMENSION_COLOR, type Markup } from '@redbeam/domain'
import { defaultNoteContent } from '../tools/noteGeometry.js'
import { sheetMarks } from './sheetMarks.js'

let n = 0
const markup = (kind: Markup['kind'], page: number, content?: unknown, scopeId: string | null = null): Markup =>
  ({ id: `m${n++}`, documentId: 'd', pageId: `d-p${page}`, scopeId, kind, rings: [], content }) as unknown as Markup
const pageOf = (id: string) => Number(id.split('-p')[1])
const marks = (list: Markup[]) => sheetMarks(list, new Set(['s1']), pageOf)
const rect = (over = {}) => ({ ...defaultNoteContent('rect'), ...over })

describe('sheetMarks', () => {
  it('gives a plain rectangle its line colour, or its fill when it has no line', () => {
    const got = marks([
      markup('note', 0, rect({ color: '#1F6FD6' })),
      markup('note', 1, rect({ width: 0, fill: '#ffd24a' })),
    ])
    expect(got.get(0)).toEqual([{ id: 'mark:#1f6fd6', label: 'Rectangle', color: '#1f6fd6' }])
    expect(got.get(1)!.map((m) => m.color)).toEqual(['#ffd24a'])
  })

  it('gives a Bluebeam highlight its colour now, and a pending Bluebeam area the colour it had', () => {
    const got = marks([
      markup('annot', 0, { subject: 'Highlight', annot: { color: '#00a000', fileColor: '#ffff00', subtype: 'Highlight' } }),
      markup('area', 0, { adopted: { nm: 'A', rev: '1' }, color: '#ff8000' }),
    ])
    expect(got.get(0)!.map((m) => [m.label, m.color])).toEqual([['Highlight', '#00a000'], ['Area', '#ff8000']])
  })

  it('shows a dimension in its own colour and an unfiled highlight as a hollow dot', () => {
    expect(marks([markup('dimension', 0), markup('shape', 0)]).get(0)!.map((m) => m.color))
      .toEqual([DIMENSION_COLOR.toLowerCase(), null])
  })

  it('draws one dot per colour, naming everything in it', () => {
    expect(marks([
      markup('note', 0, rect()), markup('note', 0, rect()),
      markup('note', 0, defaultNoteContent('cloud')),
    ]).get(0)).toEqual([{ id: 'mark:#e5322d', label: 'Rectangle, Cloud', color: '#e5322d' }])
  })

  it('leaves out links, and markups whose scope already has a dot', () => {
    expect(marks([markup('link', 0), markup('shape', 0, undefined, 's1')]).size).toBe(0)
    expect(marks([markup('shape', 0, undefined, 'gone')]).get(0)!).toHaveLength(1)
  })
})
