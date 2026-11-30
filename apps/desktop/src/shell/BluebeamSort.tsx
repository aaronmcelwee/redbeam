/**
 * The Bluebeam sort: a PDF's Bluebeam takeoff, grouped the way Bluebeam's
 * Markups list groups it, each group pointed at a scope, brought in as one
 * undo step. It takes the Takeoff pane's body while open, like Export.
 *
 * The grouping and the defaults are bluebeamSort.ts; this only shows them
 * and collects where each group goes.
 */
import { useMemo, useState } from 'react'
import {
  defaultTarget, groupItems, quantityLabel, scopeTypeFor, sortSummary, typeNameOf,
  type GroupBy, type SortFilter, type SortGroup, type SortItem, type SortTarget,
} from '../bluebeamSort.js'
import { Glyph, X } from './icons.js'

export interface BluebeamSortProps {
  items: ReadonlyArray<SortItem & { subtype: string }>
  /** The file's scopes; a group is offered those of its kind (area, linear, count). */
  scopes: ReadonlyArray<{ id: string; label: string; color: string; scopeType: string }>
  sheetLabel: (page: number) => string
  /** The markups of the group picked, shown selected on the sheet. */
  onShowGroup: (ids: readonly string[]) => void
  onApply: (plan: Array<{ group: SortGroup; target: SortTarget }>) => void
  onClose: () => void
  busy?: boolean
}

const BY: Array<[GroupBy, string]> = [
  ['subject', 'Subject and label'], ['colour', 'Colour'], ['layer', 'Layer'], ['author', 'Author'], ['type', 'Type'],
]

const targetValue = (t: SortTarget): string =>
  t.kind === 'scope' ? `scope:${t.scopeId}` : t.kind === 'new' ? `new:${t.label}` : t.kind

export function BluebeamSort(p: BluebeamSortProps) {
  const [by, setBy] = useState<GroupBy>('subject')
  const [type, setType] = useState('')
  const [colour, setColour] = useState('')
  const [layer, setLayer] = useState('')
  const [sheet, setSheet] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  // The group whose new scope is being named, and the name so far.
  const [naming, setNaming] = useState<{ key: string; name: string } | null>(null)
  // Only what somebody changed; everything else is its default.
  const [chosen, setChosen] = useState<Map<string, SortTarget>>(new Map())

  const filter: SortFilter = {
    ...(type === '' ? {} : { types: [type] }),
    ...(colour === '' ? {} : { colours: [colour] }),
    ...(layer === '' ? {} : { layers: [layer] }),
    ...(sheet === '' ? {} : { pages: [Number(sheet)] }),
  }
  const groups = useMemo(() => groupItems(p.items, by, filter),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.items, by, type, colour, layer, sheet])
  const fits = (g: SortGroup) => (g.takeoff === null ? [] : p.scopes.filter((s) => s.scopeType === scopeTypeFor(g.takeoff!)))
  const targets = useMemo(() => new Map(groups.map((g) => [g.key, chosen.get(g.key) ?? defaultTarget(g, fits(g))])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, chosen, p.scopes])
  const summary = sortSummary(groups, targets)

  const options = useMemo(() => ({
    types: [...new Set(p.items.map((i) => typeNameOf(i, i.subtype)))].sort(),
    colours: [...new Set(p.items.map((i) => i.color.toLowerCase()))].sort(),
    layers: [...new Set(p.items.map((i) => i.layer).filter((l) => l !== ''))].sort(),
    sheets: [...new Set(p.items.map((i) => i.page))].sort((a, b) => a - b),
  }), [p.items])
  // The scopes this sort will make, offered to the other groups too.
  const making = (g: SortGroup) => g.takeoff === null ? [] : [...new Set(groups.flatMap((o) => {
    const t = targets.get(o.key)
    return t?.kind === 'new' && o.takeoff === g.takeoff ? [t.label] : []
  }))]

  const set = (key: string, value: string) => {
    const next = new Map(chosen)
    const t: SortTarget = value.startsWith('scope:') ? { kind: 'scope', scopeId: value.slice(6) }
      : value.startsWith('new:') ? { kind: 'new', label: value.slice(4) }
        : value === 'keep' ? { kind: 'keep' } : { kind: 'pending' }
    next.set(key, t)
    setChosen(next)
  }
  const askNew = (g: SortGroup) => setNaming({ key: g.key, name: g.name })
  const finishNaming = () => {
    if (naming !== null && naming.name.trim() !== '') set(naming.key, `new:${naming.name.trim()}`)
    setNaming(null)
  }

  return (
    <div className="es-export bbsort" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); p.onClose() } }}>
      <div className="es-exportbar">
        <span className="es-exporttitle">Bluebeam markups</span>
        <button className="es-btn subtle icon" title="Close" aria-label="Close" onClick={p.onClose}>
          <Glyph icon={X} role="row" />
        </button>
      </div>
      <p className="bbsort-lede">
        Grouped the way Bluebeam's Markups list groups them. Pick where each group goes; it all comes in as one step, on every sheet.
      </p>
      <div className="es-sg">
        <label className="es-k" htmlFor="bb-by">Group by</label>
        <span className="es-fieldwrap wide">
          <select id="bb-by" className="es-field" value={by} onChange={(e) => { setBy(e.target.value as GroupBy); setChosen(new Map()); setPicked(null) }}>
            {BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </span>
        <label className="es-k" htmlFor="bb-type">Type</label>
        <span className="es-fieldwrap">
          <select id="bb-type" className="es-field" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {options.types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </span>
        <label className="es-k" htmlFor="bb-colour">Colour</label>
        <span className="es-fieldwrap">
          <select id="bb-colour" className="es-field" value={colour} onChange={(e) => setColour(e.target.value)}>
            <option value="">All colours</option>
            {options.colours.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </span>
        <label className="es-k" htmlFor="bb-layer">Layer</label>
        <span className="es-fieldwrap">
          <select id="bb-layer" className="es-field" value={layer} onChange={(e) => setLayer(e.target.value)} disabled={options.layers.length === 0}>
            <option value="">{options.layers.length === 0 ? 'No layers' : 'All layers'}</option>
            {options.layers.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </span>
        <label className="es-k" htmlFor="bb-sheet">Sheet</label>
        <span className="es-fieldwrap">
          <select id="bb-sheet" className="es-field" value={sheet} onChange={(e) => setSheet(e.target.value)}>
            <option value="">All sheets</option>
            {options.sheets.map((s) => <option key={s} value={String(s)}>{p.sheetLabel(s)}</option>)}
          </select>
        </span>
      </div>

      <h3 className="es-sect">Groups<span className="es-n">{groups.length}</span><span className="es-sp" /></h3>
      {groups.length === 0 && <p className="es-muted pad">Nothing matches. Clear a filter to see more.</p>}
      <div className="bbsort-list" role="list">
        {groups.map((g) => {
          const t = targets.get(g.key)!
          const value = targetValue(t)
          const sel = `bb-into-${g.key.replace(/[^a-z0-9]/gi, '-')}`
          return (
            <div key={g.key} role="listitem" className={picked === g.key ? 'bbsort-g on' : 'bbsort-g'}>
              <button
                className="bbsort-head"
                aria-pressed={picked === g.key}
                title="Select these markups on the sheets"
                onClick={() => { setPicked(g.key); p.onShowGroup(g.ids) }}
              >
                <span className="bbsort-sw" style={{ borderColor: g.color, background: `${g.color}55` }} aria-hidden="true" />
                <span className="es-rowtext">
                  <span className="es-rowname">{g.name}</span>
                  <span className="es-rowmeta">
                    {g.measured ? g.typeName : `${g.typeName}, not a measurement`} · {g.ids.length} on {g.sheets} sheet{g.sheets === 1 ? '' : 's'}
                  </span>
                </span>
                <span className="es-v">{quantityLabel(g)}</span>
              </button>
              <div className="bbsort-into">
                <label className="es-k" htmlFor={sel}>Into</label>
                {naming?.key === g.key ? (
                  <input
                    id={sel}
                    className="es-field"
                    autoFocus
                    aria-label="Name the new scope"
                    value={naming.name}
                    onChange={(e) => setNaming({ key: g.key, name: e.target.value })}
                    onBlur={finishNaming}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') finishNaming()
                      if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) }
                    }}
                  />
                ) : (
                <select
                  id={sel}
                  className="es-field"
                  value={value}
                  disabled={g.takeoff === null}
                  title={g.takeoff === null ? 'A mix of areas, lengths and counts cannot share a scope. Group by type to split it.' : undefined}
                  onChange={(e) => { if (e.target.value === 'ask') askNew(g); else set(g.key, e.target.value) }}
                >
                  {t.kind === 'new' && <option value={value}>New scope “{t.label}”</option>}
                  <option value="ask">New scope…</option>
                  {making(g).filter((l) => !(t.kind === 'new' && t.label === l)).map((l) => <option key={`n${l}`} value={`new:${l}`}>{l} (new)</option>)}
                  {fits(g).map((s) => <option key={s.id} value={`scope:${s.id}`}>{s.label}</option>)}
                  <option value="pending">Leave pending</option>
                  {!g.measured && <option value="keep">Keep as a Bluebeam markup</option>}
                </select>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="bbsort-foot">
        <button className="es-btn primary" disabled={summary.groups === 0 || p.busy === true} onClick={() => p.onApply(groups.map((g) => ({ group: g, target: targets.get(g.key)! })))}>
          {p.busy === true ? 'Bringing in…' : summary.groups === 0 ? 'Nothing to bring in'
            : `Bring in ${summary.groups} group${summary.groups === 1 ? '' : 's'} (${summary.markups} markup${summary.markups === 1 ? '' : 's'})`}
        </button>
        <button className="es-btn" onClick={p.onClose}>Cancel</button>
      </div>
    </div>
  )
}
