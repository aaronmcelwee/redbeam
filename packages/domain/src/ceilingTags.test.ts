import { describe, expect, it } from 'vitest'
import { ceilingTags, checkTags, scopeCode, type TagWord } from './ceilingTags.js'

// 1 pt = 1/12 ft (1" = 1'-0"), y down.
const FPP = 1 / 12
const w = (text: string, x: number, y: number): TagWord => ({ text, x0: x - 4, y0: y - 2, x1: x + 4, y1: y + 2 })
const rect = (x0: number, y0: number, x1: number, y1: number) => [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]]

describe('ceiling tags', () => {
  it('a code with a height just below it is a ceiling tag; a light or door mark is not', () => {
    const tags = ceilingTags([w('CL50', 100, 100), w("9' - 6\"", 100, 110), w('L2', 300, 100), w('D101', 500, 100)], FPP)
    expect(tags.map((t) => t.code)).toEqual(['CL50'])
    expect(tags[0]!.height).toBe("9' - 6\"")
  })
  it('a height drawn above the code also makes a ceiling tag (#285: Revit oval over the trapezoid)', () => {
    const tags = ceilingTags([w("10'-0\"", 100, 90), w('CL03', 100, 100), w('CL03', 400, 100), w("10'-0\"", 400, 90)], FPP)
    expect(tags.map((t) => [t.code, t.height])).toEqual([['CL03', "10'-0\""], ['CL03', "10'-0\""]])
    // the same in PDF space, y up: the height has the larger y
    expect(ceilingTags([w("9'", 100, 110), w('CL03', 100, 100)], FPP, -1).map((t) => t.code)).toEqual(['CL03'])
  })
  it('a height under one tag is not read as the height over a mark below it', () => {
    const tags = ceilingTags([w('CL05', 100, 100), w("9' - 6\"", 100, 110), w('L2', 100, 120)], FPP)
    expect(tags.map((t) => t.code)).toEqual(['CL05'])
  })
  it('reads the code in a scope label', () => {
    expect(scopeCode('CL50 - Wood')).toBe('CL50')
    expect(scopeCode('CLG-12 mesh')).toBe('CLG-12')
    expect(scopeCode('Lobby')).toBeNull()
  })
})

describe('tag check', () => {
  const tags = ceilingTags([w('CL50', 100, 100), w("10'", 100, 110), w('CL60', 600, 100), w("9'", 600, 110), w('CL50', 900, 900), w("9'", 900, 910), w('CL70', 700, 120), w("8'", 700, 130)], FPP)
  it('an area 18 ft from its tag is flagged; one on it is not', () => {
    const f = checkTags([{ id: 'a', code: 'CL50', rings: rect(50, 50, 150, 150) }, { id: 'b', code: 'CL60', rings: rect(600 + 216, 50, 900, 150) }], tags, FPP)
    expect(f.filter((x) => x.kind === 'area-off-tag').map((x) => (x as { areaId: string }).areaId)).toEqual(['b'])
  })
  it('a tag of the scope with no area on it is flagged', () => {
    const f = checkTags([{ id: 'a', code: 'CL50', rings: rect(50, 50, 150, 150) }], tags, FPP)
    expect(f.some((x) => x.kind === 'tag-without-area' && x.code === 'CL50' && x.at.x === 900)).toBe(true)
  })
  it('another scope\'s tag inside an area is an island to cut out', () => {
    const f = checkTags([{ id: 'c', code: 'CL60', rings: rect(550, 50, 800, 200) }], tags, FPP)
    expect(f.some((x) => x.kind === 'island' && x.island === 'CL70')).toBe(true)
  })
  it('a scope drawn nowhere on the sheet is not judged', () => {
    expect(checkTags([{ id: 'z', code: 'CL99', rings: rect(0, 0, 10, 10) }], tags, FPP)).toEqual([])
  })
})

describe('tags given for a flattened sheet', () => {
  it('reads only well-formed tags of the page', async () => {
    const { givenTagsFrom, textFlattened } = await import('./ceilingTags.js')
    const specs = { givenTags: { p1: [{ x: 0.2, y: 0.3, height: " 9'-0\" " }, { x: 2, y: 0.1 }, { x: 0.5 }, null], p2: [{ x: 0.1, y: 0.1 }] } }
    expect(givenTagsFrom(specs, 'p1')).toEqual([{ x: 0.2, y: 0.3, height: "9'-0\"" }])
    expect(givenTagsFrom(specs, 'p3')).toEqual([])
    expect(givenTagsFrom({}, 'p1')).toEqual([])
    expect(textFlattened(3, 50_000)).toBe(true)
    expect(textFlattened(400, 50_000)).toBe(false)
  })
})
