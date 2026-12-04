/**
 * The takeoff images' PDF (takeoffImages.ts) turned into picture files.
 *
 * Every page is rasterized by PDFium at one pixels-per-point, so text and
 * line weights read the same size in every image: `width` is the width of
 * an image as wide as they come, and a narrower one is narrower.
 */
import { openHeadlessDocument } from '../project/headlessDocument.js'
import { IMAGE_FULL_WIDTH, type TakeoffImage, type TakeoffImagesResult } from './takeoffImages.js'

export type ImageFormat = 'png' | 'jpeg'

export interface RasterImage extends TakeoffImage {
  bytes: Uint8Array
  widthPx: number
  heightPx: number
}

/** Rasterize each page of `result` to `format`, `width` pixels for the widest image. */
export async function rasterizeTakeoffImages(
  result: TakeoffImagesResult, width: number, format: ImageFormat, onEach?: () => void,
): Promise<RasterImage[]> {
  if (result.images.length === 0) return []
  const url = URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: 'application/pdf' }))
  const doc = await openHeadlessDocument(url).finally(() => URL.revokeObjectURL(url))
  try {
    const perPoint = width / IMAGE_FULL_WIDTH
    const out: RasterImage[] = []
    for (const [i, image] of result.images.entries()) {
      const px = Math.max(1, Math.round((result.pageWidths[i] ?? IMAGE_FULL_WIDTH) * perPoint))
      const bmp = await doc.raster(i, px)
      try {
        const canvas = new OffscreenCanvas(bmp.width, bmp.height)
        const ctx = canvas.getContext('2d')
        if (ctx === null) throw new Error('no 2D canvas to draw the image on')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, bmp.width, bmp.height)
        ctx.drawImage(bmp, 0, 0)
        const blob = await canvas.convertToBlob(format === 'jpeg' ? { type: 'image/jpeg', quality: 0.9 } : { type: 'image/png' })
        out.push({ ...image, bytes: new Uint8Array(await blob.arrayBuffer()), widthPx: bmp.width, heightPx: bmp.height })
      } finally {
        bmp.close()
      }
      onEach?.()
    }
    return out
  } finally {
    doc.close()
  }
}

/** "03 CL03 Ceiling panels - Area 2.png": in order, and a name a file system takes. */
export function imageFileName(image: TakeoffImage, total: number, format: ImageFormat): string {
  const digits = Math.max(2, String(total).length)
  const label = image.scope === null ? image.title : `${image.scope} - ${image.title}`
  const safe = label.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  return `${String(image.n).padStart(digits, '0')} ${safe.slice(0, 120)}.${format === 'jpeg' ? 'jpg' : 'png'}`
}

/** `folder` and `name` joined with the separator the folder already uses. */
export function joinPath(folder: string, name: string): string {
  const trimmed = folder.replace(/[\\/]+$/, '')
  const sep = trimmed.includes('\\') || /^[A-Za-z]:/.test(trimmed) ? '\\' : '/'
  return `${trimmed}${sep}${name}`
}

/** Bytes as base64, for a data URL. */
export function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
