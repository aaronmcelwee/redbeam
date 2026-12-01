import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pageStepForKey, shortcutFor, steppedPage, toolForKey } from './sheetKeys.js'

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8')

const bare = { ctrlKey: false, metaKey: false, altKey: false }
const ctrl = { ...bare, ctrlKey: true }

describe('tool shortcuts (#29)', () => {
  it('a bare letter arms its tool', () => {
    expect(toolForKey('k', bare)).toBe('calibrate')
    expect(toolForKey('K', bare)).toBe('scale-region')
    expect(toolForKey('v', bare)).toBe('select')
    expect(toolForKey('h', bare)).toBe('pan')
    expect(toolForKey('q', bare)).toBe('callout')
    expect(toolForKey('t', bare)).toBe('text')
    expect(toolForKey('j', bare)).toBeNull()
  })

  it('Ctrl+K opens the palette and arms nothing', () => {
    expect(toolForKey('k', ctrl)).toBeNull()
    expect(toolForKey('K', { ...ctrl })).toBeNull()
  })

  it('no modified letter arms a tool', () => {
    for (const key of ['v', 'h', 'a', 'l', 'c', 'x', 's', 'k']) {
      expect(toolForKey(key, ctrl)).toBeNull()
      expect(toolForKey(key, { ...bare, metaKey: true })).toBeNull()
      expect(toolForKey(key, { ...bare, altKey: true })).toBeNull()
    }
  })

  it('the drawing listener reads its letters through toolForKey', () => {
    const ws = read('../Workspace.tsx')
    expect(ws).toContain('toolForKey(e.key, e)')
    expect(ws).not.toMatch(/e\.key === '[a-zA-Z]'\)\s*\{\s*setTool\(/)
  })
})

describe('sheet stepping keys (#30)', () => {
  const keys = { ...bare, shiftKey: false }

  it('Left and PgUp go back, Right and PgDn go forward', () => {
    expect(pageStepForKey('ArrowLeft', keys)).toBe(-1)
    expect(pageStepForKey('PageUp', keys)).toBe(-1)
    expect(pageStepForKey('ArrowRight', keys)).toBe(1)
    expect(pageStepForKey('PageDown', keys)).toBe(1)
    expect(pageStepForKey('ArrowUp', keys)).toBeNull()
  })

  it('modified arrows are left alone', () => {
    expect(pageStepForKey('ArrowLeft', { ...keys, altKey: true })).toBeNull()
    expect(pageStepForKey('ArrowRight', { ...keys, ctrlKey: true })).toBeNull()
    expect(pageStepForKey('ArrowRight', { ...keys, shiftKey: true })).toBeNull()
  })

  it('stops at the first and last sheet', () => {
    expect(steppedPage(0, 5, -1)).toBeNull()
    expect(steppedPage(0, 5, 1)).toBe(1)
    expect(steppedPage(4, 5, 1)).toBeNull()
    expect(steppedPage(3, 5, -1)).toBe(2)
  })

  it('the drawing listener steps the sheets', () => {
    const ws = read('../Workspace.tsx')
    expect(ws).toContain('pageStepForKey(e.key, e)')
    expect(ws).toContain('stepPageRef.current(step)')
  })
})

describe('Pan and Select at every width (#31)', () => {
  it('are a segmented control that never folds', () => {
    const dock = read('./Dock.tsx')
    expect(dock).toContain('<div className="dockseg" role="group" aria-label="View">')
    expect(dock).not.toContain('data-collapse')
  })
})

describe('every tool names its key (#68)', () => {
  it('D arms Dimension and O arms Origin', () => {
    expect(toolForKey('d', bare)).toBe('dimension')
    expect(toolForKey('o', bare)).toBe('origin')
    expect(toolForKey('d', ctrl)).toBeNull()
    expect(toolForKey('o', ctrl)).toBeNull()
  })

  it('reads the key for a tooltip off the same table', () => {
    expect(shortcutFor('area')).toBe('A')
    expect(shortcutFor('cutout')).toBe('X')
    expect(shortcutFor('polyline')).toBe('L')
    expect(shortcutFor('count')).toBe('C')
    expect(shortcutFor('shape')).toBe('S')
    expect(shortcutFor('dimension')).toBe('D')
    expect(shortcutFor('origin')).toBe('O')
    expect(shortcutFor('scale-region')).toBe('Shift+K')
    expect(shortcutFor('direction')).toBeNull()
  })

  it('the dock writes every tool tooltip through toolTitle', () => {
    const dock = read('./Dock.tsx')
    expect(dock).toContain('toolTitle(t.id, t.title ?? t.label)')
    expect(dock).toContain('toolTitle(m.id, m.title)')
    // No key typed by hand into a title, where it could drift from the table.
    expect(dock).not.toMatch(/title: '[^']*\([A-Z]\)'/)
  })
})

describe('zoom to a box (#70)', () => {
  it('is Z and an item in the zoom menu', () => {
    const dock = read('./Dock.tsx')
    expect(dock).toContain('Zoom to a box')
    expect(read('../Workspace.tsx')).toContain('onZoomBox={armZoomBox}')
  })
})

describe('one bar, one height (option D)', () => {
  it('shows labels beside every icon, and drops them only on a narrow drawing', () => {
    const css = read('./shell.css')
    expect(css).toContain('.dock .docklabel { display: inline; }')
    expect(css).toContain('[data-fit="2"], [data-fit="3"]')
    expect(read('./Dock.tsx')).toContain('if (!dockOverflows(el)) return')
  })

  it('puts the note properties and Line | Arc | Circle in the bar, not over it', () => {
    const ws = read('../Workspace.tsx')
    expect(ws).not.toContain('above={')
    const dock = ws.slice(ws.indexOf('<Dock\n'), ws.indexOf('<DocumentPill'))
    expect(dock).toContain('<NoteStrip')
    expect(dock).toContain('<SegmentBar')
    expect(dock).toContain('<LinkBar')
  })
})
