import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Ink, areaSides, detailCondition, readDetail, sectionMarks, uncovered, type InkSeg } from './sectionMarks.js'
import type { SheetWord } from './boundary.js'

/**
 * A plan page and a details sheet, and what maxxit-submittals
 * pipeline/pdfgate (callouts.find, edges.sides, details.find) made of them.
 */
interface Case {
  segs: Array<[number, number, number, number, number, boolean]>
  fills: Array<[number, number, number, number]>
  words: Array<[string, number, number, number, number]>
  dwords: Array<[string, number, number, number, number]>
  size: [number, number]
  area: { id: string; rings: Array<Array<[number, number]>> }
  sides: Array<{ id: string; len: number; pts: Array<[number, number]> }>
  marks: Array<{ id: string; ref: string; how: string | null; judged: string; hits: Array<{ side: string; at: number; pt: [number, number] }>; notes: string[] }>
  details: Record<string, { found: boolean; why?: string; title?: string; kind?: string; condition?: string | null; mentions?: string[]; ours?: boolean; drawn_for?: string[]; box?: number[] }>
}
const here = dirname(fileURLToPath(import.meta.url))
const C = JSON.parse(readFileSync(join(here, '..', '..', '..', 'fixtures', 'submittals-parity', 'section-marks.json'), 'utf8')) as Case
const words = (ws: Case['words']): SheetWord[] => ws.map(([text, x0, y0, x1, y1]) => ({ text, x0, y0, x1, y1 }))
const area = { id: C.area.id, rings: C.area.rings.map((r) => r.map(([x, y]) => ({ x, y }))) }

describe('section marks and their details', () => {
  const sides = areaSides([area])
  it('cuts the sides as the pipeline does', () => {
    expect(sides.map((s) => [s.id, s.len, s.pts.map((p) => [p.x, p.y])])).toEqual(C.sides.map((s) => [s.id, s.len, s.pts]))
  })
  it('finds each mark, its cut and what it crosses, as the pipeline does', () => {
    const ink = new Ink(C.segs.map(([x1, y1, x2, y2, w, dashed]): InkSeg => ({ x1, y1, x2, y2, w, dashed })), C.fills.map(([x0, y0, x1, y1]) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 })))
    const got = sectionMarks(words(C.words), ink, [area.rings], sides, 'A1.21')
    expect(got.map((m) => ({ id: m.id, ref: m.ref, how: m.how, judged: m.judged, hits: m.hits.map((h) => ({ side: h.side, at: h.at, pt: [h.pt.x, h.pt.y] })), notes: m.notes })))
      .toEqual(C.marks.map((m) => ({ id: m.id, ref: m.ref, how: m.how, judged: m.judged, hits: m.hits, notes: m.notes })))
    const marked = got.flatMap((m) => m.hits.map((h) => ({ side: h.side, from: h.at - 5, to: h.at + 5 })))
    expect(uncovered(sides[0]!, marked)).toEqual([[0, 195], [205, 400]])
  })
  it('reads each detail on its own sheet, as the pipeline does', () => {
    const dw = words(C.dwords)
    for (const [ref, want] of Object.entries(C.details)) {
      const [sheet, det] = ref.split('/') as [string, string]
      if (!want.found && want.why?.includes('not in this PDF')) continue
      const got = readDetail(ref, det, sheet, 3, dw, { width: C.size[0], height: C.size[1] }, ['CL03'])
      expect({ found: got.found, why: got.why, title: got.title, kind: got.kind, condition: got.condition, mentions: got.mentions, ours: got.ours, drawn_for: got.drawnFor, box: got.box })
        .toEqual({ found: want.found, why: want.why, title: want.title, kind: want.kind, condition: want.condition, mentions: want.mentions, ours: want.ours, drawn_for: want.drawn_for, box: want.box })
    }
  })
  it('finds a detail whose scale line starts a hair left of its title, each in its own cell', () => {
    // Glyph boxes: the S of SCALE: sits left of the F of FORM, and the number is centred on the two lines.
    const dw: SheetWord[] = []
    const put = (text: string, x: number, y: number, h: number) => {
      for (const t of text.split(' ')) { const w = t.length * h * 0.6; dw.push({ text: t, x0: x, y0: y, x1: x + w, y1: y + h }); x += w + h * 0.4 }
    }
    for (let i = 0; i < 6; i++) {
      const x = 100 + (i % 3) * 950, y = 700 + Math.floor(i / 3) * 700
      put('FORM LINEAR PLANK CEILING', x + 45, y, 11)
      if (i === 4) { put('DETAIL AT CURTAIN WALL', x + 45, y + 15, 11); put('1 1/2" = 1\'-0"', x + 44, y + 30, 8) }
      else put('SCALE: 3" = 1\'-0"', x + 44.5, y + 15, 8)
      put(`0${i + 1}`, x, y + 4, 18)
      for (let k = 0; k < 12; k++) put('CLIP BY OTHERS', x + 100, y - 400 + k * 20, 7)
    }
    const size = { width: 3024, height: 2160 }
    const got = ['1', '2', '3', '4', '5', '6'].map((n) => readDetail(`A8.110/${n}`, n, 'A8.110', 1, dw, size))
    expect(got.map((d) => d.title)).toEqual(got.map((_, i) => (i === 4 ? 'FORM LINEAR PLANK CEILING DETAIL AT CURTAIN WALL' : 'FORM LINEAR PLANK CEILING')))
    for (const d of got) {
      expect(d.ours).toBe(true)
      expect(d.box![2] - d.box![0]).toBeLessThan(1000)
    }
    expect(got[5]!.box![1]).toBeGreaterThan(700)   // the lower row stops at the title above it
  })
  it('guesses wall or open from the title', () => {
    expect(detailCondition('PANEL TO GYP WALL')).toBe('wall')
    expect(detailCondition('FLOATING PANEL END')).toBe('open')
    expect(detailCondition('CEILING EDGE AT WALL')).toBeNull()
  })
})

describe('edge marks', () => {
  const side = { id: 'a/0/0', area: 'a', ring: 0, k: 0, pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }], len: 400 }
  const mark = (id: string, ref: string, at: number) => ({ id, ref, detail: '', sheet: '', at: { x: 0, y: 0 }, r: 10, notes: [], cut: null, how: 'pen' as const, judged: 'crosses' as const, hits: [{ side: 'a/0/0', at, pt: { x: at, y: 0 } }] })
  it('splits a side halfway between two details, keeps a person\'s mark, and suggests only on unmarked sides', async () => {
    const { proposeEdges } = await import('./sectionMarks.js')
    const confirmed = { id: 'e1', side: 'a/0/0', sideLen: 400, from: 350, to: 400, detail: 'A5.01/9', state: 'confirmed' as const, source: 'person' as const }
    const out = proposeEdges([side, { ...side, id: 'a/0/1' }], [mark('C1', 'A5.01/3', 50), mark('C2', 'A5.01/3', 100), mark('C3', 'A5.01/7', 300), mark('C4', 'A5.01/8', 320)],
      (ref) => ref !== 'A5.01/8', [confirmed], [{ sides: ['a/0/0', 'a/0/1'], detail: 'A5.01/3', why: 'like condition' }])
    expect(out.map((e) => [e.side, e.from, e.to, e.detail, e.state])).toEqual([
      ['a/0/0', 350, 400, 'A5.01/9', 'confirmed'],
      ['a/0/0', 0, 200, 'A5.01/3', 'proposed'],
      ['a/0/0', 200, 350, 'A5.01/7', 'proposed'],
      ['a/0/1', 0, 400, 'A5.01/3', 'proposed'],
    ])
    expect(out[1]!.marks).toEqual(['C1', 'C2'])
  })
})
