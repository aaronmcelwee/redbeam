/**
 * Builds the estimate PDF off the window's thread (estimatePackage.ts says why),
 * and an agent's takeoff images (takeoffImages.ts), which draw from the same
 * drawings. The drawings arrive as transfers and the PDF goes back as one.
 */
import { buildEstimatePdf, type EstimatePdfRequest } from './estimatePackage.js'
import { buildTakeoffImages, type TakeoffImagesRequest } from './takeoffImages.js'

type Request =
  | { id: number, kind?: 'estimate', request: EstimatePdfRequest }
  | { id: number, kind: 'images', request: TakeoffImagesRequest }

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}

scope.onmessage = (e) => {
  const m = e.data
  void (async () => {
    try {
      if (m.kind === 'images') {
        const result = await buildTakeoffImages(m.request)
        scope.postMessage({ id: m.id, ok: true, result }, [result.bytes.buffer])
      } else {
        const bytes = await buildEstimatePdf(m.request)
        scope.postMessage({ id: m.id, ok: true, bytes }, [bytes.buffer])
      }
    } catch (err) {
      scope.postMessage({ id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  })()
}
