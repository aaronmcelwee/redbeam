/**
 * Pens read through the real PDFium build, on a three-object page made for it
 * (fixtures/pdf/pens.pdf): a 2 pt red dashed line, a 0.5 pt black line and a
 * grey filled box. The boundary check tells lines apart by exactly these.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createPdfiumGeometryBackend, extractPageGeometry, PEN_DASHED, PEN_FILL_ONLY, type PdfiumLike } from './geometry.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const PDF = resolve(root, 'fixtures/pdf/pens.pdf')
const WASM = resolve(root, 'apps/desktop/public/pdfium.wasm')
const suite = existsSync(WASM) ? describe : describe.skip

suite('pens through PDFium', () => {
  it('reads width, colour, dashes and fill-only per path', async () => {
    const mod = (await import('@embedpdf/pdfium')) as unknown as { init(o: { wasmBinary: Uint8Array }): Promise<PdfiumLike & Record<string, (...a: unknown[]) => number>> }
    const p = await mod.init({ wasmBinary: new Uint8Array(readFileSync(WASM)) })
    ;(p as unknown as { PDFiumExt_Init(): void }).PDFiumExt_Init()
    const bytes = new Uint8Array(readFileSync(PDF))
    const ptr = p.pdfium.wasmExports.malloc(bytes.length)
    ;(p.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8.set(bytes, ptr)
    const doc = p['FPDF_LoadMemDocument']!(ptr, bytes.length, '')
    const page = p['FPDF_LoadPage']!(doc, 0)
    const scratch = p.pdfium.wasmExports.malloc(48)
    const g = extractPageGeometry(createPdfiumGeometryBackend(p, scratch), page, 0, { minLengthPoints: 0 })
    expect(g.pens).toBeDefined()
    const at = (y: number) => { for (let i = 0; i < g.segmentCount; i++) if (Math.abs(g.segments[i * 4 + 1]! - y) < 1e-3 && Math.abs(g.segments[i * 4 + 3]! - y) < 1e-3) return i; return -1 }
    const red = at(1 - 10 / 100), black = at(1 - 20 / 100)
    expect(g.widths![red]).toBeCloseTo(2)
    expect(g.pens![red]! & 0xffffff).toBe(0xff0000)
    expect(g.pens![red]! & PEN_DASHED).toBeTruthy()
    expect(g.widths![black]).toBeCloseTo(0.5)
    expect(g.pens![black]! & PEN_DASHED).toBeFalsy()
    const box = [...Array(g.segmentCount).keys()].filter((i) => (g.pens![i]! & PEN_FILL_ONLY) !== 0)
    expect(box.length).toBe(4)
  }, 60_000)
})
