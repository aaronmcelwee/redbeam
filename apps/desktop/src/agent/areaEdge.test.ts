import { describe, expect, it } from 'vitest'
import { onAreaEdge } from './areaEdge.js'

const page = { width: 3024, height: 2160 }
const square = [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.6, y: 0.6 }, { x: 0.2, y: 0.6 }]
const hole = [{ x: 0.3, y: 0.3 }, { x: 0.4, y: 0.3 }, { x: 0.4, y: 0.4 }, { x: 0.3, y: 0.4 }]

describe('a point on an area edge (#236)', () => {
  it('is on the edge exactly on the outline, a corner or a hole edge', () => {
    expect(onAreaEdge([square], { x: 0.2, y: 0.4 }, page)).toBe(true)
    expect(onAreaEdge([square], { x: 0.6, y: 0.6 }, page)).toBe(true)
    expect(onAreaEdge([square, hole], { x: 0.35, y: 0.3 }, page)).toBe(true)
  })
  it('allows a hair either side, in page points', () => {
    expect(onAreaEdge([square], { x: 0.2 - 1 / page.width, y: 0.4 }, page)).toBe(true)
    expect(onAreaEdge([square], { x: 0.2 - 3 / page.width, y: 0.4 }, page)).toBe(false)
  })
  it('is not on the edge in the middle or well outside', () => {
    expect(onAreaEdge([square], { x: 0.45, y: 0.45 }, page)).toBe(false)
    expect(onAreaEdge([square], { x: 0.8, y: 0.4 }, page)).toBe(false)
  })
})
