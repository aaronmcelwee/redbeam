/**
 * The primitive viewer (Aaron, 2026-11-27): what a stored primitive is
 * built on and what it is made of, in one place. One island drawn to scale
 * with its pieces, seams and hangers; the rules it follows; every variable
 * with its value, its default and the areas that differ; the component sizes
 * (member section, longest piece, largest opening) and the suspension.
 *
 * Read only. Values change through the agent tools or Setup, never here.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  drawPrimitiveArea, formatPieceLength, GENERATORS,
  type PieceResult, type PrimitiveParam, type ScopePrimitive,
} from '@redbeam/domain'

/** A generator's piece look, as the drawing and legend class it. */
const STYLE_CLASS: Record<string, string> = { frame: 'pv-frame', main: 'pv-main', cross: 'pv-cross', panel: 'pv-panel', cut: 'pv-cut', over: 'pv-over' }

const GROUP_ORDER = ['Layout', 'Members', 'Factory pieces', 'Suspension', 'Island size']

/** A centreline as typed: 207.125, never 207.12499999999997. */
const figure = (v: number): string => String(Math.round(v * 1000) / 1000)

function valueText(p: PrimitiveParam, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—'
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'number' ? `${figure(x)}"` : String(x))).join(', ')
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (typeof v === 'number') return p.kind === 'angle' ? `${figure(v)}°` : p.kind === 'measure' ? `${figure(v)}"` : figure(v)
  return String(v)
}

function Fact({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd className={value.startsWith('Not set') ? 'pv-ask' : ''}>{value}</dd></>
}

export function PrimitiveViewer({ prim, pieces, onClose }: {
  prim: ScopePrimitive
  pieces: PieceResult | undefined
  onClose: () => void
}) {
  const d = prim.definition
  const gen = GENERATORS[d.generator]
  const areas = pieces?.primitive?.areas ?? []
  const [areaId, setAreaId] = useState<string | null>(areas[0]?.markupId ?? null)
  const area = areas.find((a) => a.markupId === areaId) ?? null
  const drawing = useMemo(
    () => drawPrimitiveArea(prim, area?.markupId ?? null, area !== null ? area.used : undefined),
    [prim, area],
  )
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    dialog.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const L = drawing.length, W = drawing.width
  const facts = gen !== undefined && drawing.errors.length === 0 ? gen.facts(drawing.values, drawing) : null
  const ticks = facts?.ticks ?? { along: [], across: [] }

  // Variables, grouped as the generator lists them.
  const areaMap = prim.areas ?? {}
  const differ = (k: string) => Object.values(areaMap).filter((a) => a[k] !== undefined && a[k] !== null).length
  const groups = GROUP_ORDER
    .map((g) => ({ title: g, params: d.parameters.filter((p) => (p.group ?? gen?.schema.find((s) => s.key === p.key)?.group ?? 'Layout') === g) }))
    .filter((g) => g.params.length > 0)

  // Pieces on this island, one line a SKU.
  const skus = new Map<string, { n: number; len: number; panel: boolean; family: string }>()
  for (const p of drawing.pieces) { const s = skus.get(p.sku); skus.set(p.sku, { n: (s?.n ?? 0) + 1, len: p.length, panel: p.kind === 'panel', family: p.family }) }
  const familyRank = (f: string) => { const i = gen?.families.indexOf(f) ?? -1; return i < 0 ? 99 : i }
  // The legend: one entry a look, in family order.
  const legend: Array<{ style: string; label: string }> = []
  for (const f of gen?.families ?? []) {
    const look = gen?.look[f]
    if (look !== undefined && drawing.pieces.some((p) => p.family === f) && !legend.some((l) => l.label === look.legend)) legend.push({ style: look.style, label: look.legend })
  }
  const styleOf = (f: string) => STYLE_CLASS[gen?.look[f]?.style ?? 'cross'] ?? 'pv-cross'
  // Seams and hangers drawn at a size that reads at any island size.
  const thin = Math.min(...drawing.pieces.filter((p) => p.kind !== 'panel').map((p) => Math.min(p.rect[1] - p.rect[0], p.rect[3] - p.rect[2])), 2)

  // The drawing: along the mains left to right, across top to bottom, inches.
  const pad = Math.max(L, W) * 0.09
  // Room on the right for the main centrelines' figures.
  const vb = `${-pad} ${-pad} ${L + 2.6 * pad} ${W + 2 * pad}`
  const fs = Math.max(L, W) * 0.026

  return (
    <div className="pv-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="pv-dialog" role="dialog" aria-modal="true" aria-labelledby="pv-title" tabIndex={-1} ref={dialog}>
        <header className="pv-head">
          <div>
            <h2 id="pv-title">{d.name}</h2>
            <div className="pv-sub">
              {gen?.label ?? d.generator} · version {d.primitiveVersion}
              <span className={d.status === 'draft' ? 'pt-pill draft' : 'pt-pill ok'}>{d.status === 'draft' ? 'Draft' : 'Approved'}</span>
            </div>
          </div>
          <button type="button" className="es-btn subtle" onClick={onClose} aria-label="Close">Close</button>
        </header>
        <div className="pv-body">
          <section className="pv-left" aria-label="Drawing">
            <div className="pv-pick">
              <label htmlFor="pv-area">Island</label>
              <select id="pv-area" className="es-field" value={areaId ?? ''} onChange={(e) => setAreaId(e.target.value === '' ? null : e.target.value)}>
                {areas.length === 0 && <option value="">Typical (no areas yet)</option>}
                {areas.map((a, i) => (
                  <option key={a.markupId} value={a.markupId}>
                    {`Island ${i + 1} · ${formatPieceLength(a.used.length)} × ${formatPieceLength(a.used.width)}${a.overrides.filter((k) => k !== 'length' && k !== 'width').length > 0 ? ' · own values' : ''}`}
                  </option>
                ))}
              </select>
            </div>
            {drawing.errors.length > 0
              ? <div className="pv-errors">{drawing.errors.map((e) => <div key={e}>{e}</div>)}</div>
              : (
                <svg className="pv-svg" viewBox={vb} role="img" aria-label={`${d.name}, ${formatPieceLength(L)} by ${formatPieceLength(W)}`}>
                  <rect x={0} y={0} width={L} height={W} className="pv-outline" />
                  {drawing.pieces.map((p, i) => {
                    const [a0, a1, c0, c1] = p.rect
                    return <rect key={i} x={a0} y={c0} width={a1 - a0} height={c1 - c0} className={styleOf(p.family)}><title>{p.sku}</title></rect>
                  })}
                  {drawing.seams.map(([a, c], i) => (
                    <circle key={`s${i}`} cx={a} cy={c} r={Math.max(thin * 1.4, fs * 0.35)} className="pv-seam"><title>Seam</title></circle>
                  ))}
                  {drawing.hangers.map(([a, c], i) => (
                    <circle key={`h${i}`} cx={a} cy={c} r={Math.max(thin * 0.8, fs * 0.22)} className="pv-hanger"><title>Hanger</title></circle>
                  ))}
                  {/* Overall sizes. */}
                  <text x={L / 2} y={-pad * 0.45} className="pv-dim" fontSize={fs} textAnchor="middle">{formatPieceLength(L)} {facts?.along ?? 'along the mains'}</text>
                  <text x={-pad * 0.45} y={W / 2} className="pv-dim" fontSize={fs} textAnchor="middle" transform={`rotate(-90 ${-pad * 0.45} ${W / 2})`}>{formatPieceLength(W)}</text>
                  {/* Centrelines, where they are measured from. */}
                  {ticks.along.map((x) => (
                    <text key={`cx${x}`} x={x} y={W + pad * 0.55} className="pv-tick" fontSize={fs * 0.8} textAnchor="middle">{figure(x)}</text>
                  ))}
                  {ticks.across.map((y) => (
                    <text key={`my${y}`} x={L + pad * 0.12} y={y + fs * 0.28} className="pv-tick" fontSize={fs * 0.8}>{figure(y)}</text>
                  ))}
                </svg>
                )}
            <ul className="pv-legend">
              {legend.map((l) => <li key={l.label}><span className={`pv-key ${STYLE_CLASS[l.style] ?? 'pv-cross'}`} />{l.label}</li>)}
              <li><span className="pv-key round pv-seam" />Seams ({drawing.seams.length})</li>
              <li><span className="pv-key round pv-hanger" />Hangers ({drawing.hangers.length})</li>
            </ul>
            {facts !== null && <div className="pv-note">{facts.note}</div>}
          </section>
          <section className="pv-right">
            <h3>Design basis</h3>
            <ol className="pv-rules">{(gen?.rules ?? []).map((r) => <li key={r}>{r}</li>)}</ol>

            <h3>Components</h3>
            <dl className="pv-kv">
              {(facts?.components ?? []).map(([k, val]) => <Fact key={k} label={k} value={val} />)}
            </dl>
            <table className="pv-skus">
              <thead><tr><th>Piece</th><th>Count</th><th>LF</th></tr></thead>
              <tbody>
                {[...skus.entries()].sort((a, b) => familyRank(a[1].family) - familyRank(b[1].family) || b[1].len - a[1].len).map(([sku, s]) => (
                  <tr key={sku}><td>{sku}</td><td>{s.n}</td><td>{s.panel ? '—' : Math.round((s.n * s.len) / 12 * 10) / 10}</td></tr>
                ))}
              </tbody>
            </table>

            <h3>Suspension</h3>
            <dl className="pv-kv">
              {(facts?.suspension ?? []).map(([k, val]) => <Fact key={k} label={k} value={val} />)}
            </dl>

            <h3>Variables</h3>
            {groups.map((g) => (
              <div key={g.title} className="pv-group">
                <div className="pv-group-title">{g.title}</div>
                <table className="pv-vars">
                  <tbody>
                    {g.params.map((p) => {
                      const n = differ(p.key)
                      const scopeV = prim.parameters[p.key]
                      return (
                        <tr key={p.key}>
                          <th scope="row">
                            {p.label}{p.required === true && <span className="pv-req" title="Required">*</span>}
                            <div className="pv-key-name">{p.key}</div>
                          </th>
                          <td>
                            <div>{(p.key === 'length' || p.key === 'width') && (scopeV ?? null) === null ? 'From the drawing' : valueText(p, scopeV ?? p.default)}</div>
                            {scopeV !== undefined && scopeV !== null && p.default !== undefined && p.default !== null && <div className="pv-default">default {valueText(p, p.default)}</div>}
                            {n > 0 && <span className="pt-pill agent">{n === 1 ? '1 area differs' : `${n} areas differ`}</span>}
                            {p.help !== undefined && <div className="pv-help">{p.help}</div>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  )
}
