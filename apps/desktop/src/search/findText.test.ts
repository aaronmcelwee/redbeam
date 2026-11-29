import { describe, expect, it } from 'vitest'
import { findInPageText, foldDashes, pageForSheet, sheetKey, wordsOnPage } from './findText.js'

// "SEE C-7 AND C-70" as PDFium would give it: one run per word.
const text = 'SEE C-7 AND C-70\r\nDOOR TYPE'
const runs = [
  { start: 0, length: 3, x0: 0.10, y0: 0.20, x1: 0.13, y1: 0.21 },
  { start: 4, length: 3, x0: 0.14, y0: 0.20, x1: 0.17, y1: 0.21 },
  { start: 8, length: 3, x0: 0.18, y0: 0.20, x1: 0.21, y1: 0.21 },
  { start: 12, length: 4, x0: 0.22, y0: 0.20, x1: 0.26, y1: 0.21 },
  { start: 18, length: 4, x0: 0.10, y0: 0.30, x1: 0.14, y1: 0.31 },
  { start: 23, length: 4, x0: 0.15, y0: 0.30, x1: 0.19, y1: 0.31 },
]
const page = { text, runs }

describe('findInPageText', () => {
  it('finds every occurrence with the box of the word it is in', () => {
    const m = findInPageText(page, 'c-7')
    expect(m.map((x) => x.text)).toEqual(['C-7', 'C-70'])
    expect(m[0]!.box).toEqual({ x0: 0.14, y0: 0.2, x1: 0.17, y1: 0.21 })
    expect(m[0]!.center).toEqual({ x: 0.155, y: 0.205 })
  })

  it('keeps to whole words when asked', () => {
    expect(findInPageText(page, 'C-7', { wholeWord: true }).map((x) => x.text)).toEqual(['C-7'])
  })

  it('honours case when asked', () => {
    expect(findInPageText(page, 'c-7', { caseSensitive: true })).toEqual([])
  })

  it('boxes a phrase that spans words', () => {
    const [m] = findInPageText(page, 'door type')
    expect(m!.text).toBe('DOOR TYPE')
    expect(m!.box).toEqual({ x0: 0.1, y0: 0.3, x1: 0.19, y1: 0.31 })
  })

  it('stops at the limit', () => {
    expect(findInPageText(page, 'c', { limit: 1 })).toHaveLength(1)
  })

  it('carries on from where a previous answer stopped', () => {
    const all = findInPageText(page, 'c')
    expect(all.length).toBeGreaterThan(1)
    expect(findInPageText(page, 'c', { limit: 1 })).toEqual([all[0]])
    expect(findInPageText(page, 'c', { skip: 1 })).toEqual(all.slice(1))
    expect(findInPageText(page, 'c', { skip: all.length })).toEqual([])
  })

  it('reads runs that arrive out of text order', () => {
    const shuffled = { text, runs: [...runs].reverse() }
    expect(findInPageText(shuffled, 'c-7')).toEqual(findInPageText(page, 'c-7'))
    expect(findInPageText(shuffled, 'door type')).toEqual(findInPageText(page, 'door type'))
  })

  it('stays quick on a sheet with tens of thousands of matches', () => {
    const n = 40000
    const big = {
      text: Array.from({ length: n }, () => 'ab').join(' '),
      runs: Array.from({ length: n }, (_, i) => ({ start: i * 3, length: 2, x0: 0, y0: 0, x1: 0.1, y1: 0.1 })),
    }
    const t = performance.now()
    expect(findInPageText(big, 'a', { limit: n + 1 }).length).toBe(n)
    expect(performance.now() - t).toBeLessThan(1500)
  })

  it('finds nothing in an empty query or page', () => {
    expect(findInPageText(page, '  ')).toEqual([])
    expect(findInPageText({ text: '', runs: [] }, 'x')).toEqual([])
  })
})

describe('wordsOnPage', () => {
  it('lists words, or only those inside a box', () => {
    expect(wordsOnPage(page)).toHaveLength(6)
    expect(wordsOnPage(page, { x0: 0, y0: 0.25, x1: 1, y1: 0.4 }).map((w) => w.text)).toEqual(['DOOR', 'TYPE'])
  })
})

describe('sheets by code', () => {
  const rows = [{ page: 4, number: 'A4.0' }, { page: 5, number: 'A4.1' }, { page: 9, number: 'Page 10' }]
  it('matches punctuation and case loosely', () => {
    expect(sheetKey('A.4.0')).toBe('a40')
    expect(pageForSheet(rows, 'A.4.0')).toBe(4)
    expect(pageForSheet(rows, 'a4.1')).toBe(5)
  })
  it('says nothing rather than guess', () => {
    expect(pageForSheet(rows, 'A9')).toBeNull()
    expect(pageForSheet([{ page: 1, number: 'A-1' }, { page: 2, number: 'A1' }], 'a.1')).toBeNull()
  })
})

describe('find_text dashes', () => {
  it('finds SC-1 drawn with a non-breaking hyphen or an en dash, and boxes it', () => {
    const text = 'SC‑1 and SC–1'
    const runs = [{ start: 0, length: 4, x0: 0, y0: 0, x1: 0.1, y1: 0.1 }, { start: 5, length: 3, x0: 0.2, y0: 0, x1: 0.3, y1: 0.1 }, { start: 9, length: 4, x0: 0.4, y0: 0, x1: 0.5, y1: 0.1 }]
    const found = findInPageText({ text, runs }, 'sc-1')
    expect(found.map((m) => m.box.x0)).toEqual([0, 0.4])
    expect(foldDashes('a−b—c')).toBe('a-b-c')
  })
})
