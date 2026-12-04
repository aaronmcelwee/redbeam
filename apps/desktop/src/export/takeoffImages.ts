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
 * plan. Each picture is set alone on a page sized to it, edge to edge, with
 * no title, key or caption (a proposal has its own: Aaron, 2026-12-04), and
 * the page is rasterized (Workspace) into a PNG the agent can carry away.
 * What each shows (scope, area, sheet, quantity, a caption) comes back as data.
 *
 * Each picture fills its image: a proposal shows one at a time, so a small
 * room is drawn larger than the package draws it (never closer than 3/8" to
 * the foot, so it keeps its surroundings). The window on the sheet is the
 * package's, widened to fill.
 *
 * "Representative" is one picture per scope: the one that shows the most of
 * the product, laid out. Both picks can start with the key plan, which says
 * where on the set the work is.
 *
 * Pure data in, PDF out, so it runs in the package's worker.
 */
import { PDFDocument, rgb } from 'pdf-lib'
import { prepareSnapshots, type EstimatePdfRequest } from './estimatePackage.js'
import { fmt, hex } from './pdfBrand.js'
import { SNAPSHOT_FRAME, drawKeyPlan, drawPicture, embedDrawings, keyPlanSubject, widen } from './snapshotPages.js'
import type { SnapshotCard } from './snapshotPlan.js'

export type ImagePick = 'all' | 'representative'

export interface TakeoffImagesRequest extends Omit<EstimatePdfRequest, 'estimate' | 'snapshots'> {
  pick: ImagePick
  /** Start with a key plan of each sheet that carries takeoff. */
  overview: boolean
  /** Scopes that cannot be laid out yet, and why: they have nothing to show a client, so they get no picture. */
  blocked?: Array<[string, string]>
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
  /** Image points per drawing foot, when the sheet is scaled: at `width` pixels, pixels per foot = this x width / IMAGE_FULL_WIDTH. */
  pointsPerFoot?: number
  /** A sentence-case caption, for the agent's own use: nothing is written on the image. */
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

type Entry = { kind: 'key-plan'; cards: SnapshotCard[] } | { kind: 'snapshot'; card: SnapshotCard }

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
 * The pictures to make, in order: a key plan of each sheet that carries
 * takeoff, the sheet with the most laid-out product first (when asked for),
 * then the cards grouped by scope in the export's order, every card or each
 * scope's best one. Pure.
 */
export function chooseImages(
  cards: readonly SnapshotCard[], scopeOrder: readonly string[], pick: ImagePick, overview: boolean,
): Entry[] {
  const out: Entry[] = []
  if (overview) {
    const bySheet = new Map<string, SnapshotCard[]>()
    for (const c of cards) {
      const key = `${c.documentId}#${c.pageIndex}`
      bySheet.set(key, [...(bySheet.get(key) ?? []), c])
    }
    // Laid-out product outweighs anything only measured: a sheet of empty
    // boxes is not where the work is.
    const sheetWeight = (list: SnapshotCard[]) => list.reduce((n, c) => {
      const [laidOut, , qty] = weight(c)
      return n + 1 + qty + laidOut * 1e6
    }, 0)
    for (const list of [...bySheet.values()].sort((a, b) => sheetWeight(b) - sheetWeight(a))) out.push({ kind: 'key-plan', cards: list })
  }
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
  const blocked = new Map(req.blocked ?? [])
  const order = req.scopes.map((s) => s.id).filter((id) => !blocked.has(id))
  const shown = plan.cards.filter((c) => !blocked.has(c.scopeId))
  const entries = chooseImages(shown, order, req.pick, req.overview)
  const skipped = req.scopes.filter((s) => blocked.has(s.id))
  if (skipped.length > 0) {
    notes.push(`${skipped.length} scope${skipped.length === 1 ? ' is' : 's are'} not laid out yet, so ${skipped.length === 1 ? 'it has' : 'they have'} no picture: ${
      skipped.map((s) => `${s.label} (needs ${blocked.get(s.id)})`).join('; ')}.`)
  }
  const start = Math.max(0, Math.floor(req.offset))
  const batch = entries.slice(start, req.limit === null ? undefined : start + Math.max(0, Math.floor(req.limit)))

  const doc = await PDFDocument.create()
  doc.setProducer('REDBEAM')
  const scopeOf = new Map(req.scopes.map((s) => [s.id, s]))
  // Only the sheets this batch draws are carried in.
  const needed = batch.flatMap((e) => (e.kind === 'snapshot' ? [e.card] : e.cards))
  const sheets = await embedDrawings(doc, needed, drawings, (id) => names.get(id) ?? id)

  // The picture alone, edge to edge: a proposal sets its own titles and
  // captions (Aaron, 2026-12-04), so what each image shows comes back as data.
  const images: TakeoffImage[] = []
  const pageWidths: number[] = []
  for (const [i, entry] of batch.entries()) {
    const n = start + i + 1
    if (entry.kind === 'key-plan') {
      const subject = keyPlanSubject(entry.cards)
      if (subject === null) continue
      const at = fitFrame(subject.aspect)
      const page = doc.addPage([at.w, at.h])
      const shown = await drawKeyPlan(doc, page, sheets, subject, (id) => scopeOf.get(id)?.color, { x: 0, y: 0, w: at.w, h: at.h })
      pageWidths.push(page.getWidth())
      images.push({
        n, kind: 'key-plan', scopeId: null, scope: null, title: 'Key plan', sheet: shown.sheetLabel, quantity: null,
        ...(shown.pointsPerFoot !== null && shown.pointsPerFoot > 0 ? { pointsPerFoot: shown.pointsPerFoot } : {}),
        caption: `Key plan, ${shown.sheetLabel}`,
      })
      continue
    }

    const { card } = entry
    const sc = scopeOf.get(card.scopeId)
    // The picture as large as an image holds, its window on the sheet the
    // package's. Never closer than CLOSEST: a small room is shown in its
    // surroundings, not blown up until the drawing's text fills it.
    const fill = Math.min(MAX.w / card.width, MAX.h / card.height)
    const k = Math.min(fill, card.scale === null ? 4 : CLOSEST / card.scale.pointsPerFoot)
    const w = Math.max(card.width * k, MIN_W)
    const h = card.height * k
    const big: SnapshotCard = { ...card, zoom: card.zoom * k, width: w, height: h }
    const page = doc.addPage([w, h])
    await drawPicture(doc, page, sheets, big, { x: 0, y: 0, w, h }, widen(big, w, h), hex(sc?.color ?? '#888888'))
    pageWidths.push(page.getWidth())
    const qty = qtyText(card)
    const scopeLabel = sc?.label ?? 'Takeoff'
    images.push({
      n, kind: 'snapshot', scopeId: card.scopeId, scope: sc?.label ?? null, title: card.title, sheet: card.sheetLabel, quantity: qty,
      ...(card.scale !== null ? { pointsPerFoot: card.scale.pointsPerFoot * k } : {}),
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
