/**
 * Takeoff pictures for an AI agent to put in a proposal of its own.
 *
 * Aaron, 2026-12-04: agents "need the ability to call export-grade snapshots
 * or images of the takeoff to insert into its own proposal, instead of doing
 * a separate export package … all images or just representative ones.
 * Proposals often need visuals that look better or are clearer than just a
 * screenshot of the drawing itself." And: "export grade" means "styled like
 * the takeoff images that are shown in the takeoff export".
 *
 * So these are the package's own snapshots (snapshotPlan.ts, snapshotPages.ts):
 * the sheet's vectors dimmed grey, the installed product bold in its scope's
 * colour, the offcut faded past the edge, trim on the area's edge, the key
 * plan. Each picture is set on a page of its own, sized to it, with the scope
 * and the key above it and the package's caption under it, and the page is
 * then rasterized (Workspace) into a PNG the agent can carry away.
 *
 * Each picture fills its image: a proposal shows one at a time, so a small
 * room is drawn larger than the package draws it (never closer than 3/8" to
 * the foot, so it keeps its surroundings), and the scale bar under it says
 * how large. The window on the sheet is the package's, widened to fill.
 *
 * "Representative" is one picture per scope: the one that shows the most of
 * the product, laid out. Both picks can start with the key plan, which says
 * where on the set the work is.
 *
 * Pure data in, PDF out, so it runs in the package's worker.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { prepareSnapshots, type EstimatePdfRequest } from './estimatePackage.js'
import { BRAND, fit, fmt, hex, type Fonts, type Pen } from './pdfBrand.js'
import {
  SNAPSHOT_FRAME, caption, drawKeyPlan, drawPicture, embedDrawings, keyPlanSubject, legendKeys, scaleBar, widen,
  type Frame,
} from './snapshotPages.js'
import type { SnapshotCard } from './snapshotPlan.js'

export type ImagePick = 'all' | 'representative'

export interface TakeoffImagesRequest extends Omit<EstimatePdfRequest, 'estimate' | 'snapshots'> {
  /** Each scope's product, as the package names it, by scope id. */
  products: Array<[string, string]>
  pick: ImagePick
  /** Start with the key plan. */
  overview: boolean
  /** Where in the whole list this batch starts, from 0. */
  offset: number
  /** How many this batch holds; null for the rest. */
  limit: number | null
}

export interface TakeoffImage {
  /** Its place in the whole list, from 1: the same on every call with the same inputs. */
  n: number
  kind: 'key-plan' | 'snapshot'
  scopeId: string | null
  scope: string | null
  /** "Area 2", "Group 1", or "Key plan". */
  title: string
  sheet: string
  quantity: string | null
  /** A sentence-case caption for a proposal. */
  caption: string
}

export interface TakeoffImagesResult {
  /** One page per image, in order. */
  bytes: Uint8Array
  images: TakeoffImage[]
  /** Each page's width in points, so every image can be rasterized at one pixels-per-point. */
  pageWidths: number[]
  /** How many images the whole list holds. */
  total: number
  notes: string[]
}

/** An image's widest picture, points: the width an image `width` pixels wide is drawn at. */
export const IMAGE_FULL_WIDTH = 760
const PAD = 18
const MAX = { w: IMAGE_FULL_WIDTH - 2 * PAD, h: 470 } as const
/** The narrowest picture: the caption needs the room. */
const MIN_W = 430
const HEADER = 44
/** The closest an image comes, image points per drawing foot: 3/8" = 1'-0". */
const CLOSEST = 27
const CAPTION = 30

type Entry = { kind: 'key-plan' } | { kind: 'snapshot'; card: SnapshotCard }

/** How much of its product a picture shows: laid-out takeoff first, then the most of it. */
function weight(card: SnapshotCard): [number, number, number] {
  const laidOut = card.pieces.length > 0 || card.bands.length > 0 ? 1 : 0
  return [laidOut, card.kind === 'area' ? 1 : 0, (card.quantity?.value ?? 0) + card.members * 1e-6]
}
const heavier = (a: SnapshotCard, b: SnapshotCard) => {
  const wa = weight(a), wb = weight(b)
  for (let i = 0; i < wa.length; i++) if (wa[i] !== wb[i]) return wa[i]! > wb[i]!
  return false
}

/**
 * The pictures to make, in order: the key plan (when asked for), then the
 * cards grouped by scope in the export's order, every card or each scope's
 * best one. Pure.
 */
export function chooseImages(
  cards: readonly SnapshotCard[], scopeOrder: readonly string[], pick: ImagePick, overview: boolean,
): Entry[] {
  const out: Entry[] = []
  if (overview && cards.length > 0) out.push({ kind: 'key-plan' })
  for (const id of scopeOrder) {
    const mine = cards.filter((c) => c.scopeId === id)
    if (mine.length === 0) continue
    if (pick === 'all') {
      for (const card of mine) out.push({ kind: 'snapshot', card })
    } else {
      let best = mine[0]!
      for (const c of mine) if (heavier(c, best)) best = c
      out.push({ kind: 'snapshot', card: best })
    }
  }
  return out
}

const qtyText = (card: SnapshotCard) => (card.quantity === null ? null : `${fmt(card.quantity.value)} ${card.quantity.unit}`)

/** Render a batch of the images as one PDF, a page each. */
export async function buildTakeoffImages(req: TakeoffImagesRequest): Promise<TakeoffImagesResult> {
  // Planned exactly as the package plans them, so a picture shows the same window.
  const { drawings, plan, names, notes } = await prepareSnapshots(req, SNAPSHOT_FRAME)
  const order = req.scopes.map((s) => s.id)
  const entries = chooseImages(plan.cards, order, req.pick, req.overview)
  const start = Math.max(0, Math.floor(req.offset))
  const batch = entries.slice(start, req.limit === null ? undefined : start + Math.max(0, Math.floor(req.limit)))

  const doc = await PDFDocument.create()
  doc.setProducer('REDBEAM')
  const fonts: Fonts = {
    text: await doc.embedFont(StandardFonts.Helvetica),
    display: await doc.embedFont(StandardFonts.HelveticaBold),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  }
  const scopeOf = new Map(req.scopes.map((s) => [s.id, s]))
  const productOf = new Map(req.products)
  const subject = req.overview ? keyPlanSubject(plan.cards) : null
  // Only the sheets this batch draws are carried in.
  const needed = batch.flatMap((e) => (e.kind === 'snapshot' ? [e.card] : subject?.cards ?? []))
  const sheets = await embedDrawings(doc, needed, drawings, (id) => names.get(id) ?? id)

  const images: TakeoffImage[] = []
  const pageWidths: number[] = []
  for (const [i, entry] of batch.entries()) {
    const n = start + i + 1
    if (entry.kind === 'key-plan') {
      if (subject === null) continue
      const at = fitFrame(subject.aspect)
      const page = doc.addPage([at.w + 2 * PAD, PAD + CAPTION + at.h + HEADER + PAD])
      const pen: Pen = { page, ...fonts }
      const frame: Frame = { x: PAD, y: PAD + CAPTION, w: at.w, h: at.h }
      const shown = await drawKeyPlan(doc, page, sheets, subject, (id) => scopeOf.get(id)?.color, frame)
      const top = frame.y + frame.h + HEADER
      page.drawText('Key plan', { x: PAD, y: top - 17, size: 13, font: fonts.display, color: BRAND.ink })
      // Every scope on the sheet, in its colour.
      let x = PAD
      const ky = top - 33
      for (const id of order.filter((s) => subject.cards.some((c) => c.scopeId === s))) {
        const sc = scopeOf.get(id)!
        const label = fit(fonts.text, 7.5, sc.label, 180)
        const w = 12 + fonts.text.widthOfTextAtSize(label, 7.5)
        if (x + w > frame.x + frame.w) break
        page.drawRectangle({ x, y: ky - 1, width: 8, height: 8, color: hex(sc.color) })
        page.drawText(label, { x: x + 12, y: ky, size: 7.5, font: fonts.text, color: BRAND.inkDim })
        x += w + 14
      }
      let cx = PAD
      const cy = frame.y - 14
      const head = fit(fonts.text, 7.5, shown.sheetLabel, frame.w - 160)
      page.drawText(head, { x: cx, y: cy, size: 7.5, font: fonts.text, color: BRAND.inkFaint })
      cx += fonts.text.widthOfTextAtSize(head, 7.5) + 10
      if (shown.pointsPerFoot !== null && shown.pointsPerFoot > 0) cx = scaleBar(pen, cx, cy, shown.pointsPerFoot) + 10
      if (subject.others > 0) {
        const tail = `·  takeoff on ${subject.others} more sheet${subject.others === 1 ? '' : 's'}`
        page.drawText(fit(fonts.text, 7.5, tail, frame.x + frame.w - cx), { x: cx, y: cy, size: 7.5, font: fonts.text, color: BRAND.inkFaint })
      }
      pageWidths.push(page.getWidth())
      images.push({
        n, kind: 'key-plan', scopeId: null, scope: null, title: 'Key plan', sheet: shown.sheetLabel, quantity: null,
        caption: `Key plan, ${shown.sheetLabel}`,
      })
      continue
    }

    const { card } = entry
    const sc = scopeOf.get(card.scopeId)
    const color = hex(sc?.color ?? '#888888')
    // The picture as large as an image holds, its window on the sheet the
    // package's; the scale bar follows it (an image has no paper size, so
    // the printed scale's name would say nothing true).
    // Never closer than CLOSEST: a small room is shown in its surroundings,
    // not blown up until the drawing's text is the size of the title.
    const fill = Math.min(MAX.w / card.width, MAX.h / card.height)
    const k = Math.min(fill, card.scale === null ? 4 : CLOSEST / card.scale.pointsPerFoot)
    const w = Math.max(card.width * k, MIN_W)
    const h = card.height * k
    const big: SnapshotCard = {
      ...card,
      zoom: card.zoom * k,
      width: w,
      height: h,
      scale: card.scale === null ? null : { pointsPerFoot: card.scale.pointsPerFoot * k, label: '' },
    }
    const page = doc.addPage([w + 2 * PAD, PAD + CAPTION + h + HEADER + PAD])
    const pen: Pen = { page, ...fonts }
    const at: Frame = { x: PAD, y: PAD + CAPTION, w, h }
    await drawPicture(doc, page, sheets, big, at, widen(big, w, h), color)
    caption(pen, big, at, color)

    // The scope, its product, and the key to what the colours mean.
    const top = at.y + h + HEADER
    page.drawCircle({ x: PAD + 5, y: top - 12.5, size: 5, color })
    const scopeLabel = sc?.label ?? 'Takeoff'
    page.drawText(fit(fonts.display, 13, scopeLabel, w - 17), { x: PAD + 16, y: top - 17, size: 13, font: fonts.display, color: BRAND.ink })
    const product = productOf.get(card.scopeId) ?? ''
    const ky = top - 33
    let x = PAD + 16
    if (product !== '') {
      const p = fit(fonts.text, 8, product, Math.min(260, w * 0.4))
      page.drawText(p, { x, y: ky, size: 8, font: fonts.text, color: BRAND.inkDim })
      x += fonts.text.widthOfTextAtSize(p, 8) + 16
    }
    for (const key of legendKeys(pen, color, [big])) {
      const kw = 16 + fonts.text.widthOfTextAtSize(key.label, 7)
      if (x + kw > at.x + w) break
      key.draw(x, ky)
      page.drawText(key.label, { x: x + 16, y: ky, size: 7, font: fonts.text, color: BRAND.inkDim })
      x += kw + 12
    }
    pageWidths.push(page.getWidth())
    const qty = qtyText(card)
    images.push({
      n, kind: 'snapshot', scopeId: card.scopeId, scope: sc?.label ?? null, title: card.title, sheet: card.sheetLabel, quantity: qty,
      caption: `${scopeLabel}, ${card.title.toLowerCase()} on ${card.sheetLabel}${qty === null ? '' : `: ${qty}`}`,
    })
  }
  // A white page behind nothing would read as a failure: an empty batch is an empty PDF.
  if (doc.getPageCount() === 0) doc.addPage([10, 10]).drawRectangle({ x: 0, y: 0, width: 10, height: 10, color: rgb(1, 1, 1) })
  return { bytes: await doc.save(), images, pageWidths, total: entries.length, notes: [...notes, ...sheets.notes] }
}

/** The key plan's frame: as large as an image holds at its aspect. */
function fitFrame(aspect: number): { w: number; h: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1.5
  let w = MAX.w
  let h = w / a
  if (h > MAX.h) { h = MAX.h; w = Math.max(MIN_W, h * a) }
  return { w, h }
}
