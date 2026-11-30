/**
 * fixtures/ui/bluebeam.pdf: the sweep's drawing as Revu leaves it after a
 * takeoff (the Bluebeam sort's sweep step). Measured areas under two labels on
 * two sheets, a count, two plain green rectangles on a "Spec sections" layer
 * marking a specification section, a revision cloud, and Bluebeam's own sheet
 * scale. Run from the repo root: node fixtures/ui/make-bluebeam.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'

const d = await PDFDocument.load(readFileSync('fixtures/ui/sweep.pdf'))
const ctx = d.context
const measure = () => ctx.obj({ Type: 'Measure', Subtype: 'RL', R: PDFString.of('1/8" = 1\'-0"'),
  X: [ctx.obj({ Type: 'NumberFormat', U: PDFString.of('ft'), C: 1 / 9, D: 100 })],
  A: [ctx.obj({ Type: 'NumberFormat', U: PDFString.of('sf'), C: 1, D: 100 })] })
const layer = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Spec sections') }))
let n = 0
const nm = (s) => PDFString.of(`${s}${String(++n).padStart(16 - s.length, '0')}`)
const rectPoly = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h]
const area = (label, color, x, y, w, h) => ctx.obj({
  Type: 'Annot', Subtype: 'Polygon', NM: nm('AREA'), IT: 'PolygonDimension', MeasurementTypes: 1 | 128,
  Subj: PDFString.of('Area Measurement'), Label: PDFString.of(label), T: PDFString.of('estimator'),
  Rect: [x, y, x + w, y + h], Vertices: rectPoly(x, y, w, h), C: color, IC: color, CA: 0.5, Measure: measure(),
})
const square = (x, y, w, h) => ctx.obj({
  Type: 'Annot', Subtype: 'Square', NM: nm('SPEC'), Subj: PDFString.of('Rectangle'), T: PDFString.of('estimator'),
  Rect: [x, y, x + w, y + h], C: [0.2, 0.7, 0.2], OC: layer,
})
const BLUE = [0, 0.5, 0.75], ORANGE = [1, 0.5, 0]
const annotsOn = (i, list) => d.getPage(i).node.set(PDFName.of('Annots'), ctx.obj(list.map((a) => ctx.register(a))))
annotsOn(0, [
  area('ACT-1 2x2 lay-in', BLUE, 120, 420, 220, 160),
  area('ACT-1 2x2 lay-in', BLUE, 360, 420, 180, 160),
  area('ACT-1 2x2 lay-in', BLUE, 120, 220, 200, 160),
  area('WD-2 wood baffle', ORANGE, 560, 420, 200, 160),
  ctx.obj({ Type: 'Annot', Subtype: 'Polygon', NM: nm('COUNT'), Subj: PDFString.of('Count Measurement'), MeasurementTypes: 8192 | 128,
    T: PDFString.of('estimator'), Rect: [600, 220, 760, 300], Vertices: [610, 230, 660, 260, 710, 230, 750, 290], C: [1, 0, 0] }),
  square(820, 120, 300, 260),
  square(820, 420, 300, 260),
  ctx.obj({ Type: 'Annot', Subtype: 'Polygon', NM: nm('CLOUD'), Subj: PDFString.of('Cloud'), BE: { S: 'C', I: 1 },
    Rect: [380, 200, 540, 320], Vertices: rectPoly(380, 200, 160, 120), C: [1, 0, 0] }),
])
annotsOn(1, [
  area('ACT-1 2x2 lay-in', BLUE, 160, 300, 300, 220),
  area('ACT-1 2x2 lay-in', BLUE, 500, 300, 260, 220),
])
for (const i of [0, 1]) {
  d.getPage(i).node.set(PDFName.of('VP'), ctx.obj([
    ctx.obj({ Type: 'Viewport', Name: PDFString.of('Viewport'), BBox: [0, 0, 1224, 792], Measure: measure() }),
  ]))
}
writeFileSync('fixtures/ui/bluebeam.pdf', await d.save({ useObjectStreams: false }))
