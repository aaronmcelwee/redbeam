import { describe, expect, it } from 'vitest'
import { PDFDocument, lineTo, moveTo, popGraphicsState, pushGraphicsState, stroke } from 'pdf-lib'
import { buildTakeoffImages, chooseImages, IMAGE_FULL_WIDTH, type TakeoffImagesRequest } from './takeoffImages.js'
import { imageFileName, joinPath } from './takeoffImageFiles.js'

/** A drawing: one 1000 x 700 sheet of linework. */
async function drawing(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([1000, 700])
  const ops = []
  for (let i = 0; i < 40; i++) ops.push(pushGraphicsState(), moveTo(i * 25, 0), lineTo(i * 25, 700), stroke(), popGraphicsState())
  page.pushOperators(...ops)
  return doc.save()
}

const box = (x0: number, y0: number, x1: number, y1: number) =>
  [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]]

/** Two scopes: three rooms of CL03 (one big), one of CL02. */
const request = async (over: Partial<TakeoffImagesRequest> = {}): Promise<TakeoffImagesRequest> => ({
  scopes: [{ id: 's1', label: 'CL03', color: '#2B6CB0' }, { id: 's2', label: 'CL02', color: '#C05621' }],
  markups: [
    { id: 'a', scopeId: 's1', documentId: 'd1', pageId: 'd1-p0', kind: 'area', rings: box(0.05, 0.05, 0.12, 0.1) },
    { id: 'b', scopeId: 's1', documentId: 'd1', pageId: 'd1-p0', kind: 'area', rings: box(0.3, 0.3, 0.7, 0.7) },
    { id: 'c', scopeId: 's1', documentId: 'd1', pageId: 'd1-p0', kind: 'area', rings: box(0.8, 0.05, 0.86, 0.1) },
    { id: 'd', scopeId: 's2', documentId: 'd1', pageId: 'd1-p0', kind: 'area', rings: box(0.05, 0.8, 0.2, 0.95) },
  ],
  pieces: [],
  sheets: [['d1-p0', { width: 1000, height: 700, feetPerPoint: 1 / 9 }]],
  labels: [['d1-p0', 'A1.203']],
  drawings: [{ documentId: 'd1', name: 'Set.pdf', bytes: await drawing(), rotations: [] }],
  notes: [],
  pick: 'all',
  overview: true,
  offset: 0,
  limit: null,
  ...over,
})

const sizes = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getSize())

describe('buildTakeoffImages', () => {
  it('makes every picture, a page each, after the key plan, in scope order', async () => {
    const out = await buildTakeoffImages(await request())
    expect(out.total).toBe(5)
    expect(out.images.map((i) => [i.n, i.kind, i.scope])).toEqual([
      [1, 'key-plan', null], [2, 'snapshot', 'CL03'], [3, 'snapshot', 'CL03'], [4, 'snapshot', 'CL03'], [5, 'snapshot', 'CL02'],
    ])
    const pages = await sizes(out.bytes)
    expect(pages).toHaveLength(5)
    // Every picture fills its image: none narrower than the caption needs, none wider than an image is.
    for (const [i, p] of pages.entries()) {
      expect(p.width).toBeLessThanOrEqual(IMAGE_FULL_WIDTH + 0.01)
      expect(p.width).toBeGreaterThan(400)
      expect(out.pageWidths[i]).toBeCloseTo(p.width)
    }
    expect(out.images[2]!.caption).toMatch(/^CL03, area \d on A1\.203: [\d,.]+ SF$/)
  })

  it('representative: one picture per scope, the one with the most product', async () => {
    const out = await buildTakeoffImages(await request({ pick: 'representative', overview: false }))
    expect(out.images.map((i) => i.scope)).toEqual(['CL03', 'CL02'])
    // The big room: 400 x 280 sheet points at 1/9 ft a point.
    expect(out.images[0]!.quantity).toBe('1,383 SF')
  })

  it('pages through the list: the same numbers on every call', async () => {
    const first = await buildTakeoffImages(await request({ limit: 2 }))
    const rest = await buildTakeoffImages(await request({ offset: 2 }))
    expect(first.images.map((i) => i.n)).toEqual([1, 2])
    expect(rest.images.map((i) => i.n)).toEqual([3, 4, 5])
    expect(first.total).toBe(5)
    expect(await sizes(rest.bytes)).toHaveLength(3)
  })

  it('still draws the takeoff when the drawing cannot be read, and says so', async () => {
    const out = await buildTakeoffImages(await request({
      drawings: [{ documentId: 'd1', name: 'Set.pdf', bytes: new Uint8Array([1, 2, 3]), rotations: [] }],
      pick: 'representative',
    }))
    expect(out.images).toHaveLength(3)
    expect(out.notes.join(' ')).toMatch(/Set\.pdf/)
  })
})

describe('scopes and sheets', () => {
  it('gives a scope that cannot be laid out no picture, and says why', async () => {
    const out = await buildTakeoffImages(await request({ blocked: [['s2', 'Panel W']] }))
    expect(out.images.map((i) => i.scope)).toEqual([null, 'CL03', 'CL03', 'CL03'])
    expect(out.notes.join(' ')).toMatch(/CL02 \(needs Panel W\)/)
  })

  it('draws a key plan of every sheet with takeoff, the one with the most product first', async () => {
    const base = await request()
    const second = { ...base, markups: [...base.markups, { id: 'e', scopeId: 's2', documentId: 'd1', pageId: 'd1-p1', kind: 'area', rings: box(0.1, 0.1, 0.2, 0.2) }],
      sheets: [...base.sheets, ['d1-p1', { width: 1000, height: 700, feetPerPoint: 1 / 9 }]] as TakeoffImagesRequest['sheets'],
      labels: [...base.labels, ['d1-p1', 'A1.204']] as TakeoffImagesRequest['labels'] }
    const out = await buildTakeoffImages({ ...second, pick: 'representative' })
    expect(out.images.filter((i) => i.kind === 'key-plan').map((i) => i.sheet)).toEqual(['A1.203', 'A1.204'])
  })
})

describe('chooseImages', () => {
  it('has nothing to show for no takeoff, not even a key plan', () => {
    expect(chooseImages([], ['s1'], 'representative', true)).toEqual([])
  })
})

describe('image files', () => {
  it('are named in order, by scope and picture, with what a file system refuses taken out', () => {
    const image = { n: 3, kind: 'snapshot' as const, scopeId: 's1', scope: 'CL03: Ceiling / "panels"', title: 'Area 2', sheet: 'A1.203', quantity: null, caption: '' }
    expect(imageFileName(image, 12, 'png')).toBe('03 CL03 Ceiling panels - Area 2.png')
    expect(imageFileName({ ...image, n: 7 }, 140, 'jpeg')).toBe('007 CL03 Ceiling panels - Area 2.jpg')
    expect(imageFileName({ ...image, kind: 'key-plan', scope: null, title: 'Key plan', n: 1 }, 5, 'png')).toBe('01 Key plan.png')
  })

  it('join the folder with the separator it uses', () => {
    expect(joinPath('C:\\Users\\me\\Desktop\\Pics\\', 'a.png')).toBe('C:\\Users\\me\\Desktop\\Pics\\a.png')
    expect(joinPath('/home/me/pics', 'a.png')).toBe('/home/me/pics/a.png')
  })
})
