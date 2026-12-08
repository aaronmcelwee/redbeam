import { describe, expect, it } from 'vitest'
import { checkScale, statedScales } from './statedScale.js'

describe('statedScales', () => {
  it('reads architectural, engineering and metric scales, and the notes', () => {
    const text = [
      '1 REFLECTED CEILING PLAN', 'SCALE: 1/8" = 1\'-0"',
      '3 DETAIL', 'SCALE: 1 1/2″ = 1′-0″',
      'SITE PLAN 1" = 20\'',
      'ENLARGED 1:50',
      'SCALE: AS NOTED',
      'DATE 2026:11', 'REV 1/8/26',
    ].join('\n')
    const { scales, notes } = statedScales({ text })
    expect(scales.map((s) => s.presetId)).toEqual(['arch-1-8', null, 'eng-20', 'metric-50'])
    expect(scales[1]!.feetPerDrawingInch).toBeCloseTo(2 / 3, 6)
    expect(scales[0]!.feetPerPoint).toBeCloseTo(8 / 72, 9)
    expect(notes.map((n) => n.text)).toEqual(['SCALE: AS NOTED'])
  })
})

describe('a number before the scale that is not part of it', () => {
  it('reads "01 1/8\" = 1\'-0\"" as 1/8" (#156)', () => {
    const { scales } = statedScales({ text: 'ENLARGED PLAN\n01 1/8" = 1\'-0"' })
    expect(scales.map((s) => s.presetId)).toEqual(['arch-1-8'])
    expect(scales[0]!.text).toBe('1/8" = 1\'-0"')
  })
  it('drops a view number a gap of words away on the same line (#227)', () => {
    const text = '1 3/8" = 1\'-0"'
    const runs = [
      { start: 0, length: 1, x0: 0.094, y0: 0.5, x1: 0.1, y1: 0.51 },
      { start: 2, length: 3, x0: 0.5, y0: 0.5, x1: 0.51, y1: 0.51 },
      { start: 5, length: 1, x0: 0.511, y0: 0.5, x1: 0.512, y1: 0.51 },
      { start: 7, length: 1, x0: 0.514, y0: 0.5, x1: 0.516, y1: 0.51 },
      { start: 9, length: 5, x0: 0.518, y0: 0.5, x1: 0.546, y1: 0.51 },
    ]
    const { scales } = statedScales({ text, runs })
    expect(scales.map((s) => s.presetId)).toEqual(['arch-3-8'])
    expect(scales[0]!.box!.x0).toBe(0.5)
  })
  it('keeps a real 1 1/2" scale whose words sit side by side', () => {
    const text = '1 1/2" = 1\'-0"'
    const runs = [
      { start: 0, length: 1, x0: 0.5, y0: 0.5, x1: 0.505, y1: 0.51 },
      { start: 2, length: 4, x0: 0.508, y0: 0.5, x1: 0.52, y1: 0.51 },
    ]
    expect(statedScales({ text, runs }).scales[0]!.feetPerDrawingInch).toBeCloseTo(2 / 3, 6)
  })
})

describe('checkScale', () => {
  it('says a written dimension agrees with 1/8" scale', () => {
    // 12'-6" at 1/8" = 1'-0" is 1.5625" on paper = 112.5 pt.
    const r = checkScale({ x: 0.1, y: 0.5 }, { x: 0.1 + 112.5 / 3456, y: 0.5 }, '12\'-6"', { width: 3456, height: 2592 }, 8 / 72)
    if ('error' in r) throw new Error(r.error)
    expect(r.impliedPresetId).toBe('arch-1-8')
    expect(r.agrees).toBe(true)
    const wrong = checkScale({ x: 0.1, y: 0.5 }, { x: 0.1 + 112.5 / 3456, y: 0.5 }, '12\'-6"', { width: 3456, height: 2592 }, 4 / 72)
    if ('error' in wrong) throw new Error(wrong.error)
    expect(wrong.agrees).toBe(false)
    expect(wrong.errorPercent).toBeCloseTo(-50, 1)
  })
})
