/**
 * The sheet index — the panel that replaced the file tree.
 *
 * The file tree was answering the wrong question. A drawing set is one PDF
 * with 110 sheets in it, so the tree rendered exactly one row and navigated
 * nothing; the thing an estimator actually moves through is the sheets. Which
 * is what the Qt build's left panel showed, and why this is the parity gap
 * that mattered most.
 *
 * Grouping, titles and fallbacks are decided in `sheets.ts` — this component
 * only renders and filters. The one behaviour that lives here is scrolling the
 * current sheet into view, because that is a DOM concern.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, Glyph, Search } from './icons.js'
import { hasSheetActions, SheetMenu, type SheetActions } from './SheetMenu.js'
import { BookmarkTree } from './BookmarkTree.js'
import { useClampedPopover } from './popover.js'
import {
  buildSheetIndex, filterSheets, sheetDots, type SheetIndexInput, type SheetMark, type SheetRow,
} from './sheets.js'
import {
  clickSheet, describeSelection, EMPTY_SELECTION, rightClickSheet, selectedInOrder,
  type SheetSelection,
} from './sheetSelection.js'

/** Which view of Contents was last shown, kept per viewer. */
const VIEW_KEY = 'redbeam.contents-view'

export interface SheetIndexProps extends SheetIndexInput, SheetActions {
  /** 0-based index of the sheet on screen. */
  current: number
  onGoToPage: (page: number) => void
  /** Feet per point per page, for the badge. Absent means not set. */
  scaleOf?: (page: number) => number | null
  /**
   * Shown instead of "no document open" while that is not yet known — the
   * folder is still being read, or the drawing is still opening. An empty
   * index that has not finished loading must not claim to be empty.
   */
  pending?: string | null
  /**
   * Naming the sheets from two boxes on the title block (titleBlock.ts).
   * `reading` counts the sheets read so far while the reading runs.
   */
  titleBlock?: {
    named: boolean
    reading: { done: number; total: number } | null
    onPick: () => void
  }
}

export function SheetIndex({
  current, onGoToPage, onSetScale, onRotate, onPrint, scaleOf, pending = null, titleBlock, ...input
}: SheetIndexProps) {
  const actions: SheetActions = {
    ...(onSetScale !== undefined ? { onSetScale } : {}),
    ...(onRotate !== undefined ? { onRotate } : {}),
    ...(onPrint !== undefined ? { onPrint } : {}),
  }
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'sheets' | 'bookmarks'>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'bookmarks' ? 'bookmarks' : 'sheets' } catch { return 'sheets' }
  })
  const chooseView = (v: 'sheets' | 'bookmarks') => {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* a convenience only */ }
  }
  const [selection, setSelection] = useState<SheetSelection>(EMPTY_SELECTION)
  const [menu, setMenu] = useState<{ x: number, y: number, pages: number[] } | null>(null)
  const groups = useMemo(() => buildSheetIndex(input), [
    input.pageCount, input.shape, input.outline, input.labels, input.takeoffPages, input.pageScopes, input.pageMarks, input.named,
  ])
  const shown = useMemo(() => filterSheets(groups, query), [groups, query])

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const currentRef = useRef<HTMLButtonElement | null>(null)

  // Follow the document. Without this, paging with the dock leaves the index
  // showing wherever it was last scrolled, which is the sheet you just left.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const withTakeoff = groups.reduce((n, g) => n + g.rows.filter((r) => r.hasTakeoff).length, 0)

  /*
   * The pages currently ON SCREEN, in order, which is what a shift-range
   * means. Groups collapse and the search box filters, so this is not simply
   * 0..pageCount — and a range that quietly included sheets nobody can see
   * would apply a scale to them too.
   */
  const visible = useMemo(() => {
    const out: number[] = []
    for (const g of shown) {
      if (g.label !== null && collapsed.has(g.label)) continue
      for (const r of g.rows) out.push(r.page)
    }
    return out
  }, [shown, collapsed])

  const labelFor = (page: number) => {
    for (const g of groups) {
      const hit = g.rows.find((r) => r.page === page)
      if (hit !== undefined) return hit.number
    }
    return `Page ${page + 1}`
  }

  const row = (r: SheetRow) => (
    <button
      key={r.page}
      ref={r.page === current ? currentRef : undefined}
      className={`sheetrow${r.page === current ? ' active' : ''}`
        + `${selection.pages.has(r.page) ? ' picked' : ''}`}
      aria-current={r.page === current ? 'true' : undefined}
      aria-selected={selection.pages.has(r.page)}
      onClick={(e) => {
        setSelection((prev) => clickSheet(
          prev, r.page, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }, visible,
        ))
        // A modified click is building a selection, not asking to read that
        // sheet — paging away mid-selection loses the drawing you were on.
        if (!e.shiftKey && !e.ctrlKey && !e.metaKey) onGoToPage(r.page)
      }}
      onContextMenu={(e) => {
        if (!hasSheetActions(actions)) return
        e.preventDefault()
        const next = rightClickSheet(selection, r.page)
        setSelection(next)
        setMenu({ x: e.clientX, y: e.clientY, pages: selectedInOrder(next) })
      }}
      title={r.title === '' ? r.number : `${r.number} — ${r.title}`}
    >
      {/*
        ONE LINE. The number and the title used to stack, which put nine
        sheets on a screen with room for sixteen — and an index is scanned
        down the number column, not read. The number is the identifier, so
        it is never the thing that truncates: the title takes what is left
        and gives way first. The row's grid says so (see `.sheetrow`).
      */}
      <span className="sheetnum">{r.number}</span>
      {/* Nested so the title can hide itself when its cell is too narrow to
          say anything — a container query styles only what is inside. */}
      <span className="sheettitle"><span>{r.title}</span></span>
      {/*
        ONE trailing cell. The row is a grid — number, title, trailing — and
        the badge used to be a fourth child, which grid wrapped onto a second
        row: every unscaled sheet showed its page number alone on a line
        beneath the title. The things that trail share a cell.
      */}
      <span className="sheettrail">
        {/*
          An unscaled sheet says so. Nothing on it can be measured, and finding
          that out from a quantity that came back empty is the long way round.
        */}
        {scaleOf !== undefined && r.hasTakeoff && scaleOf(r.page) === null && (
          <span className="sheetunscaled" title="This sheet has no scale set">no scale</span>
        )}
        <SheetDots row={r} />
        <span className="sheetpage">{r.page + 1}</span>
      </span>
    </button>
  )

  // Sheets or the PDF's own bookmarks. Offered only when the PDF has bookmarks.
  const viewSwitch = input.outline.length === 0 ? null : (
    <div className="contentsview" role="tablist" aria-label="Show">
      <button role="tab" aria-selected={view === 'sheets'} className={view === 'sheets' ? 'on' : ''} onClick={() => chooseView('sheets')}>Sheets</button>
      <button role="tab" aria-selected={view === 'bookmarks'} className={view === 'bookmarks' ? 'on' : ''} onClick={() => chooseView('bookmarks')}>Bookmarks</button>
    </div>
  )

  if (view === 'bookmarks' && input.outline.length > 0) {
    return (
      <>
        {viewSwitch}
        <BookmarkTree outline={input.outline} current={current} onGoToPage={onGoToPage} labelFor={labelFor} {...actions} />
      </>
    )
  }

  return (
    <>
      {viewSwitch}
      <div className="panesearch">
        <Glyph icon={Search} role="small" />
        <input
          value={query}
          placeholder="Find a sheet"
          aria-label="Find a sheet"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setQuery('') }}
        />
      </div>

      <div className="panebody">
        {shown.length === 0 && input.pageCount === 0 && pending !== null && (
          <div className="paneempty pending" role="status">{pending}</div>
        )}
        {shown.length === 0 && (input.pageCount > 0 || pending === null) && (
          <div className="paneempty">
            {input.pageCount === 0
              ? (
                <>
                  <div>No drawing open.</div>
                  <div className="panehint">
                    Open one from Project files, or press + in the tab strip to
                    add a PDF. Its sheets are listed here.
                  </div>
                </>
                )
              : `No sheet matches “${query}”.`}
          </div>
        )}
        {shown.map((g, i) => {
          if (g.label === null) return <div key={i}>{g.rows.map(row)}</div>
          const isOpen = !collapsed.has(g.label)
          return (
            <section className="sheetgroup" key={g.label}>
              <button
                className="sheetgrouphead"
                aria-expanded={isOpen}
                onClick={() => setCollapsed((prev) => {
                  const next = new Set(prev)
                  if (next.has(g.label!)) next.delete(g.label!)
                  else next.add(g.label!)
                  return next
                })}
              >
                <Glyph icon={ChevronRight} role="small" />
                <span className="grow">{g.label}</span>
                <span>{g.rows.length}</span>
              </button>
              {isOpen && g.rows.map(row)}
            </section>
          )
        })}
      </div>

      {menu !== null && (
        <SheetMenu
          at={menu}
          pages={menu.pages}
          heading={describeSelection({ pages: new Set(menu.pages), anchor: null }, labelFor)}
          actions={actions}
          onClose={() => setMenu(null)}
        />
      )}

      {titleBlock !== undefined && input.pageCount > 0 && (
        /*
         * The names come from somewhere, and when they are wrong the fix is
         * here, under the list that shows them: point at the title block.
         * Aaron, 2026-11-25: most of a 264-sheet set read as its contract
         * number.
         */
        <div className="titlefoot">
          {titleBlock.reading !== null
            ? (
              <span className="titlefoot-note" role="status">
                <progress max={titleBlock.reading.total} value={titleBlock.reading.done} />
                Reading title blocks · {titleBlock.reading.done} of {titleBlock.reading.total}
              </span>
              )
            : titleBlock.named
              ? <span className="titlefoot-note">Names read from the title block</span>
              : <span className="titlefoot-note">Names wrong?</span>}
          <button type="button" className="titlefoot-link" onClick={titleBlock.onPick}>
            {titleBlock.named ? 'Change boxes' : 'Read from title block…'}
          </button>
        </div>
      )}

      <div className="panefoot">
        {input.pageCount === 0
          ? (pending ?? 'No sheets')
          : selection.pages.size > 1
            ? `${selection.pages.size} of ${input.pageCount} sheets selected`
            : `${input.pageCount} sheets · ${withTakeoff} with takeoff`}
      </div>
    </>
  )
}

/**
 * What is drawn on a sheet, as dots: the scopes' colours, then the colours of
 * every other markup on it (sheetMarks.ts).
 *
 * On the RIGHT of the row, beside the page number, because that is where the
 * eye lands after the number and the title — and because a dot on the left
 * used to be the only signal, in ink, saying "something is here" without
 * saying what. A ceiling plan carrying the metal panel scope and the baffle
 * scope now shows amber and green, and one with a red rectangle shows red. A
 * markup with no scope and no colour of its own shows a hollow dot, so it is
 * not invisible just because it is unfiled.
 *
 * The count past the cap is decided in `sheets.ts`; the page number never
 * moves because this cell has a budget and the number has its own.
 */
function SheetDots({ row }: { row: SheetRow }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const dots: SheetMark[] = [...row.scopes, ...row.marks]
  if (!row.hasTakeoff && dots.length === 0) return null
  const { shown, more } = sheetDots(dots)
  const names = row.scopes.map((s) => s.label).join(', ')
  const others = [...new Set(row.marks.flatMap((m) => m.label.split(', ')))].join(', ')
  const said = [
    names === '' ? '' : `${row.scopes.length === 1 ? 'Scope' : 'Scopes'} on this sheet: ${names}`,
    others === '' ? '' : `Markups in no scope: ${others}`,
  ].filter((s) => s !== '').join('. ') || 'Carries takeoff in no scope'
  return (
    <span
      className="sheetscopes"
      role="img"
      aria-label={said}
      // Empty, so the row's own tooltip does not open over the names.
      title=""
      onPointerEnter={(e) => {
        const first = e.currentTarget.querySelector('.sheetdot')?.getBoundingClientRect()
        if (first !== undefined) setAt({ x: first.left, y: first.top + first.height / 2 })
      }}
      onPointerLeave={() => setAt(null)}
    >
      {shown.length === 0 && <span className="sheetdot unscoped" />}
      {shown.map((s) => <Dot key={s.id} color={s.color} />)}
      {more > 0 && <span className="sheetmore">+{more}</span>}
      {at !== null && <DotNames at={at} row={row} onClose={() => setAt(null)} />}
    </span>
  )
}

function Dot({ color }: { color: string | null }) {
  return color === null
    ? <span className="sheetdot unscoped" />
    : <span className="sheetdot" style={{ background: color }} />
}

/**
 * The dots, opened out: each one with the name of what it is.
 *
 * Aaron, 2026-12-22: "When you hover over them, they expand to show the scope
 * they are". The first dot stays exactly where it was and its name unfolds to
 * the right of it, over the drawing, so the sheet's own name stays readable;
 * the rest follow below, past the cap too. The pointer goes through it, so
 * running down the list opens each row's in turn.
 */
function DotNames({ at, row, onClose }: { at: { x: number; y: number }; row: SheetRow; onClose: () => void }) {
  const clamp = useClampedPopover<HTMLDivElement>(true, [at.x, at.y, row])
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // The list can scroll out from under a pointer that has not moved.
  useEffect(() => {
    const close = () => closeRef.current()
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [])
  return createPortal(
    <div className="dotnames" aria-hidden="true" ref={clamp.ref} style={{ left: at.x, top: at.y, ...clamp.style }}>
      {row.scopes.map((s) => (
        <div className="dotname" key={s.id}><Dot color={s.color} /><span>{s.label}</span></div>
      ))}
      {row.marks.map((m) => (
        <div className="dotname loose" key={m.id}><Dot color={m.color} /><span>{m.label}</span></div>
      ))}
      {row.scopes.length + row.marks.length === 0 && (
        <div className="dotname loose"><Dot color={null} /><span>In no scope</span></div>
      )}
    </div>,
    document.body,
  )
}
