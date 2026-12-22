/**
 * The dots a sheet row shows for markups that belong to no scope.
 *
 * Aaron, 2026-12-22: "let all color-coded dots appear in the sheet list,
 * regardless of markup type ... incl highlights and plain rectangles". A
 * scope's markups already gave the row its scope's dot; a note, an unfiled
 * highlight, a dimension or a Bluebeam markup gave it nothing, or a hollow
 * one. Each colour drawn on a sheet is now one dot, in the colour the markup
 * is drawn in.
 *
 * Links are left out: they are how a set is read, and an auto-linked set has
 * them on nearly every sheet, so their dot would say nothing.
 */
import { DIMENSION_COLOR, type Markup } from '@redbeam/domain'
import { NOTE_SUBJECT } from '../export/noteAnnots.js'
import { importedColour } from '../overlay.js'
import { heldColorOf, heldLabelOf } from '../tools/heldAnnots.js'
import { noteContentOf } from '../tools/noteGeometry.js'
import type { SheetMark } from './sheets.js'

const KIND_LABEL: Partial<Record<Markup['kind'], string>> = {
  area: 'Area', polyline: 'Length', count: 'Count', cutout: 'Cutout', shape: 'Highlight',
  highlight: 'Highlight', callout: 'Callout', dimension: 'Dimension',
}

/** The colour a scopeless markup is drawn in (null when it has none of its own), and what it is. */
function lookOf(m: Markup): { color: string | null; label: string } {
  if (m.kind === 'annot') return { color: heldColorOf(m), label: heldLabelOf(m) }
  if (m.kind === 'dimension') return { color: DIMENSION_COLOR, label: 'Dimension' }
  const note = noteContentOf(m)
  if (note !== null) {
    // A shape with no border shows only its fill.
    const fillOnly = note.width === 0 && note.shape !== 'text' && note.fill !== null
    return { color: fillOnly ? note.fill : note.color, label: NOTE_SUBJECT[note.shape] }
  }
  return { color: importedColour(m) ?? null, label: KIND_LABEL[m.kind] ?? 'Markup' }
}

/**
 * One mark per colour per page, in the order the colours were first drawn.
 *
 * `scopeIds` are the scopes that give a page a dot of their own; a markup
 * whose scope is not among them is treated as having none.
 */
export function sheetMarks(
  markups: ReadonlyArray<Markup>,
  scopeIds: ReadonlySet<string>,
  pageOf: (pageId: string) => number | null,
): Map<number, SheetMark[]> {
  const pages = new Map<number, Map<string, { color: string | null; labels: Set<string> }>>()
  for (const m of markups) {
    if (m.kind === 'link' || m.kind === 'calibration') continue
    if (m.scopeId !== null && scopeIds.has(m.scopeId)) continue
    const page = pageOf(m.pageId)
    if (page === null) continue
    const { color, label } = lookOf(m)
    const key = color?.toLowerCase() ?? 'none'
    const here = pages.get(page) ?? new Map<string, { color: string | null; labels: Set<string> }>()
    const mark = here.get(key) ?? { color: color?.toLowerCase() ?? null, labels: new Set<string>() }
    mark.labels.add(label)
    here.set(key, mark)
    pages.set(page, here)
  }
  return new Map([...pages].map(([page, marks]) => [
    page,
    [...marks].map(([key, m]) => ({ id: `mark:${key}`, label: [...m.labels].join(', '), color: m.color })),
  ]))
}
