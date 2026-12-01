/**
 * The dock — ONE floating bar over the drawing (option D, approved by Aaron
 * 2026-12-01): one surface, one height, as narrow as its contents, showing
 * only what the moment needs. Pan and Select lead it in every state; the
 * sheet, zoom and scale end it; what is between changes with what you are
 * doing (ToolPill below says how).
 *
 * It replaced two pills, a note-property strip floating over them and a
 * segment bar at the top of the drawing. Commands and panel openers stay out
 * of it, as before: they are the prompt's and the sidebar's.
 */
import { useDismiss } from './dismiss.js'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ScaleRegion, Scope } from '@redbeam/domain'
import {
  SCALE_PRESETS, feetPerPointForPreset, matchPreset, presetGroups, scaleLabel,
  type ScalePreset,
} from '@redbeam/domain'
import type { Tool } from '../draw.js'
import { DRAWING_COLOR_CHOICES, type DrawingColors } from '../drawingColors.js'
import { countableKinds, scopeProductLabel } from '@redbeam/domain'
import {
  Area, Check, ChevronDown, ChevronRight, Compass, Count, Crop, Crosshair, Cursor, Cutout,
  Glyph, Hand, Highlighter, Maximize, Minus, Move, Plus, Polyline, Round, Ruler, Trash2,
  LinkIcon, OriginPin, RotateSheetCcw, RotateSheetCw, StretchHorizontal,
  ArrowShape, Callout, CloudShape, EllipseShape, LineShape, PenShape, PolygonShape, RectShape, TextBox,
} from './icons.js'
import { shortcutFor } from './sheetKeys.js'
import type { Icon } from './icons.js'
import { useClampedPopover } from './popover.js'
import { CalibrationEntry, type CalibrationEntryProps } from './CalibrationEntry.js'
import { RegionList } from '../scale/RegionList.js'
import { ScalePicker } from '../scale/ScalePicker.js'

/**
 * The TAKEOFF tools a scope is measured with. Which of them the bar shows is
 * the active scope's to say (`countableKinds`): an area scope gets Area and
 * Cutout, a length scope Linear, a count scope Count. A tool the scope would
 * ignore is never on offer, so it can never be picked by mistake.
 */
const TOOLS: Array<{ id: Tool; label: string; title: string; icon: Icon }> = [
  { id: 'area', label: 'Area', title: 'Area: click the corners, or drag a rectangle', icon: Area },
  { id: 'cutout', label: 'Cutout', title: 'Cutout: take a hole out of an area', icon: Cutout },
  { id: 'polyline', label: 'Linear', title: 'Linear: click along a run, Enter to finish', icon: Polyline },
  { id: 'count', label: 'Count', title: 'Count: one click per item', icon: Count },
]

/** Setup for a patterned area scope, in the scope chip's menu. */
const SETUP: Array<{ id: Tool; label: string; title: string; icon: Icon }> = [
  { id: 'direction', label: 'Set direction', title: 'Set the way the material runs, drawn as an arrow', icon: Compass },
  /*
   * Where an area's pattern starts: its 0,0 (#69), with snapping. The
   * right-click on an area ("Start the pattern here") stays.
   */
  { id: 'origin', label: 'Set pattern start', title: 'Set where an area\'s pattern starts: click its corner, an edge or a point inside it', icon: OriginPin },
]

/** The tools a takeoff is drawn with, setup included: with one in hand the bar is in its drawing state. */
const TAKEOFF_TOOLS: ReadonlySet<string> = new Set(['area', 'cutout', 'polyline', 'count', 'direction', 'origin'])

/**
 * Pan and Select: always the first two controls, in every state (Aaron,
 * 2026-12-01). Pan moves the sheet; Select picks markups (Kenneth,
 * 2026-09-10: "I need a select tool for marquee selections").
 */
const VIEW_TOOLS: Array<{ id: 'pan' | 'select'; label: string; title: string; icon: Icon }> = [
  { id: 'pan', label: 'Pan', title: 'Move the sheet', icon: Hand },
  { id: 'select', label: 'Select', title: 'Select markups: click one, or drag a box around several', icon: Cursor },
]

/**
 * The markup tools: clouds, leaders, shapes and a pen, as one menu. They
 * leave notes with no scope, so they need no takeoff.
 */
export type MarkupTool = 'cloud' | 'callout' | 'arrow' | 'line' | 'rect' | 'ellipse' | 'polygon' | 'pen'
export const MARKUP_TOOLS: Array<{ id: MarkupTool; label: string; title: string; icon: Icon }> = [
  { id: 'cloud', label: 'Cloud', title: 'Cloud: drag a box, or click its corners and double-click', icon: CloudShape },
  { id: 'callout', label: 'Cloud + leader', title: 'Cloud with a leader and text: draw the cloud, then click where the text goes', icon: Callout },
  { id: 'arrow', label: 'Leader', title: 'Leader with text: drag from what it points at to where the text goes', icon: ArrowShape },
  { id: 'line', label: 'Line', title: 'Line: drag from end to end', icon: LineShape },
  { id: 'rect', label: 'Rectangle', title: 'Rectangle: drag a box', icon: RectShape },
  { id: 'ellipse', label: 'Ellipse', title: 'Ellipse: drag its box', icon: EllipseShape },
  { id: 'polygon', label: 'Polygon', title: 'Polygon: click its corners and double-click', icon: PolygonShape },
  { id: 'pen', label: 'Pen', title: 'Pen: draw freehand', icon: PenShape },
]

/**
 * Everything in the Markup menu: a text box, the shapes, then what is read
 * off the sheet rather than taken off — Highlight, Dimension and Link. None
 * of them reaches a quantity, which is why none of them is in the takeoff
 * part of the bar.
 */
const MARKUP_MENU: Array<{ id: Tool; label: string; title: string; icon: Icon; sep?: true }> = [
  // Kenneth, 2026-11-26: "T should give me a text box".
  { id: 'text', label: 'Text', title: 'Text box: drag a box, or click, then type', icon: TextBox },
  ...MARKUP_TOOLS.map((m) => ({ ...m, id: m.id as Tool })),
  { id: 'shape', label: 'Highlight', title: 'Highlight: drag across what to mark; counts nothing', icon: Highlighter, sep: true },
  { id: 'dimension', label: 'Dimension', title: 'Measure one length and write it on the sheet', icon: Ruler },
  // A box that jumps to another sheet (Kenneth #12).
  { id: 'link', label: 'Link', title: 'Link: drag a box over a callout, then pick the sheet it goes to', icon: LinkIcon },
]
const MARKUP_MENU_IDS: ReadonlySet<string> = new Set(MARKUP_MENU.map((m) => m.id))

/**
 * The four scales the page-scale popover offers up front. A commercial
 * interiors set is drawn at one of these far more often than not; the full
 * list stays behind a disclosure.
 */
const COMMON_SCALES = ['arch-1-8', 'arch-1-4', 'metric-50', 'metric-100'] as const

/** A tooltip with the key that arms the tool, when it has one (#68). */
export function toolTitle(id: string, title: string): string {
  const key = shortcutFor(id)
  return key === null ? title : `${title} (${key})`
}

// --------------------------------------------------------------- menus --

/**
 * A dock button that opens a menu above it. The menu is anchored to the
 * button and kept inside the viewport (popover.ts); a click outside closes it.
 */
function MenuButton({
  className = 'dockbtn', face, title, label, menuLabel, disabled = false, align = 'left', menuClass = '', role = 'menu', style, children,
}: {
  className?: string
  face: React.ReactNode
  title: string
  label?: string
  menuLabel: string
  disabled?: boolean
  align?: 'left' | 'right'
  menuClass?: string
  role?: 'menu' | 'listbox'
  style?: React.CSSProperties | undefined
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  const clamp = useClampedPopover<HTMLDivElement>(open)
  return (
    <div ref={ref} className="dockmenuwrap">
      <button
        className={className}
        aria-haspopup={role}
        aria-expanded={open}
        aria-label={label}
        title={title}
        disabled={disabled}
        style={style}
        onClick={() => setOpen((v) => !v)}
      >
        {face}
        <Glyph icon={ChevronDown} role="small" style={{ transform: 'rotate(180deg)' }} />
      </button>
      {open && (
        <div className={`dockmenu ${align} ${menuClass}`} role={role} aria-label={menuLabel} ref={clamp.ref} style={clamp.style}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------ tool pill --

/** A bidding round, as the scope menu needs to name and switch it. */
export interface DockEstimate { id: string; name: string }

/** Markups picked with Select or Pan, and what the bar can do with them. */
export interface DockSelection {
  count: number
  /** Move them into a scope, or out of every scope with null. */
  onMove: (scopeId: string | null) => void
  onDelete: () => void
}

export interface ToolPillProps {
  tool: Tool
  onTool: (t: Tool) => void
  scopes: Scope[]
  activeScope: string | null
  onScope: (id: string) => void
  /** Whether a takeoff is under way; Done leaves it. */
  takeoff: boolean
  onTakeoff: (on: boolean) => void
  /**
   * Take off in this scope: make it active and pick up the tool it is
   * measured with. The bar's Take off menu and the scope chip both end here.
   * Absent, picking a scope only makes it active.
   */
  onTakeoffIn?: (scopeId: string) => void
  /** The scope's running total, as the chip shows it ("1,240 SF"), or null with nothing drawn. */
  scopeTotal?: (scopeId: string) => string | null
  /**
   * The rounds, the open one, and the way to switch. Absent when there are
   * no rounds to switch between.
   */
  estimates?: DockEstimate[]
  /** Light: one file, no rounds, so the scope menu does not head itself with an "Estimate". */
  fileMode?: boolean
  openEstimateId?: string | null
  onEstimate?: (id: string) => void
  /** Ask the sidebar to add a scope to the open round. */
  onAddScope?: () => void
  /** Markups per scope, for the menu's count. Absent in a harness with none. */
  markupCountFor?: (scopeId: string) => number
  /** Open the estimates panel, for a project with no round yet. */
  onOpenEstimates?: () => void
  /** Whether a drawing is open. With none, the controls are disabled in place. */
  documentOpen?: boolean
  /** Selected markups. With some selected and Pan or Select in hand, the bar shows what can be done to them. */
  selection?: DockSelection
  /**
   * The tool's own controls, in the bar beside it: the note properties for a
   * markup tool or selected notes, Line | Arc | Circle mid-trace, Link all
   * for the Link tool. One bar, one height: none of them floats on its own.
   */
  options?: React.ReactNode
  /** A trace is under way: `options` take the tool segment's place and Enter finishes. */
  tracing?: boolean
}

/**
 * THE BAR (option D, approved by Aaron 2026-12-01): one floating surface,
 * one height, as narrow as what it holds, showing only what the moment needs.
 *
 *   Pan | Select  ·  what you are doing  ·  sheet, zoom, scale
 *
 * Pan and Select are always first and the sheet controls always last; the
 * middle changes with the state:
 *
 *   at rest      Markup ▾  and the primary Take off ▾ (it opens the scopes)
 *   drawing      the scope chip with its running total, the scope's tools
 *                (Area | Cutout for an area scope, nothing more for length
 *                or count, where the scope says what the click does), Done
 *   mid-trace    Line | Arc | Circle in the tools' place, "Enter to finish"
 *   markup       the markup type, its properties, Done
 *   selection    how many, Move to ▾, Delete
 *
 * This replaced two pills, a strip of note properties over them and a
 * segment bar at the top of the drawing — four surfaces at three heights
 * (Aaron: "a really broken, tacky implementation").
 */
export function ToolPill({
  tool, onTool, scopes, activeScope, onScope, takeoff, onTakeoff, onTakeoffIn, scopeTotal,
  estimates = [], fileMode = false, openEstimateId = null, onEstimate, onAddScope, markupCountFor, onOpenEstimates,
  documentOpen = true, selection, options, tracing = false,
}: ToolPillProps) {
  const [roundsOpen, setRoundsOpen] = useState(false)
  const active = scopes.find((s) => s.id === activeScope) ?? null
  const round = estimates.find((e) => e.id === openEstimateId) ?? null
  const switchable = onEstimate !== undefined && estimates.length > 0
  const offTitle = (t: string) => (documentOpen ? t : 'Open a drawing first')
  const pickScope = (id: string) => { if (onTakeoffIn !== undefined) onTakeoffIn(id); else onScope(id) }

  const button = (t: { id: Tool; label: string; title: string; icon: Icon }, extra = '') => (
    <button
      key={t.id}
      className={`dockbtn docktool${extra}`}
      aria-pressed={tool === t.id}
      aria-label={t.label}
      title={offTitle(toolTitle(t.id, t.title ?? t.label))}
      disabled={!documentOpen}
      onClick={() => onTool(t.id)}
    >
      <Glyph icon={t.icon} role="inline" filled={tool === t.id} />
      <span className="docklabel">{t.label}</span>
    </button>
  )

  /* The round, then its scopes, then the way to add one. */
  const scopeRows = (close: () => void, onPick: (id: string) => void, checked: string | null) => (
    <>
      {!fileMode && <div className="scopemenuest">
        <span className="menuhead">Estimate</span>
        <button
          className="scopemenuswitch"
          aria-expanded={switchable ? roundsOpen : undefined}
          disabled={!switchable}
          title={switchable ? 'Switch round' : undefined}
          onClick={() => { if (switchable) setRoundsOpen((v) => !v) }}
        >
          <Glyph icon={Round} role="row" />
          <span className="scopemenuname">{round?.name ?? 'No estimate open'}</span>
          {switchable && estimates.length > 1 && <Glyph icon={ChevronDown} role="small" />}
        </button>
      </div>}
      {switchable && roundsOpen && estimates.map((e) => (
        <button
          key={e.id}
          className="menuitem scopemenuround"
          role="option"
          aria-selected={e.id === openEstimateId}
          onClick={() => { onEstimate(e.id); setRoundsOpen(false) }}
        >
          <span className="grow">{e.name}</span>
          {e.id === openEstimateId && <span className="dockcheck"><Glyph icon={Check} role="small" filled /></span>}
        </button>
      ))}
      {!fileMode && <div className="menusep" />}
      <div className="menuhead">Scopes</div>
      {scopes.length === 0 && (
        <div className="menunote">
          <span>
            {round === null && !fileMode
              ? 'No estimate is open. Start one in the Estimates panel; scopes live inside it.'
              : `No scopes in this ${fileMode ? 'file' : 'estimate'} yet. Add one and it becomes the target for what you draw.`}
          </span>
        </div>
      )}
      {scopes.map((sc) => {
        const n = markupCountFor?.(sc.id)
        return (
          <button
            key={sc.id}
            className="menuitem scopemenurow"
            role="option"
            aria-selected={sc.id === checked}
            title={`${sc.label} — ${scopeProductLabel(sc)}${n === undefined ? '' : ` · ${n} markup${n === 1 ? '' : 's'}`}`}
            onClick={() => { onPick(sc.id); close() }}
          >
            <span className="scopedot" style={{ background: sc.color }} aria-hidden="true" />
            <span className="scopemenutext">
              <span className="scopemenulabel">{sc.label}</span>
              <span className="scopemenusub">
                {scopeProductLabel(sc)}
                {n !== undefined && ` · ${n} markup${n === 1 ? '' : 's'}`}
              </span>
            </span>
            {sc.id === checked && <span className="dockcheck"><Glyph icon={Check} role="small" filled /></span>}
          </button>
        )
      })}
      {round === null && !fileMode && onOpenEstimates !== undefined && (
        <>
          <div className="menusep" />
          <button className="menuitem" onClick={() => { onOpenEstimates(); close() }}>
            <Glyph icon={Round} role="inline" /><span className="grow">Open the estimates panel</span>
          </button>
        </>
      )}
      {onAddScope !== undefined && (round !== null || fileMode) && (
        <>
          <div className="menusep" />
          <button className="menuitem" onClick={() => { onAddScope(); close() }}>
            <Glyph icon={Plus} role="inline" /><span className="grow">Add scope…</span>
          </button>
        </>
      )}
    </>
  )

  const markupFace = MARKUP_MENU.find((m) => m.id === tool)
  const markupMenu = (
    <MenuButton
      className={markupFace === undefined ? 'dockbtn dockmarkupbtn' : 'dockbtn dockmarkupbtn current'}
      face={markupFace === undefined
        ? <><Glyph icon={CloudShape} role="inline" /><span className="docklabel">Markup</span></>
        : <><Glyph icon={markupFace.icon} role="inline" filled /><span className="docklabel">{markupFace.label}</span></>}
      title={offTitle(markupFace === undefined ? 'Text, clouds, shapes, highlight, dimension and links' : 'Change the markup type')}
      label={markupFace === undefined ? 'Markup' : `Markup: ${markupFace.label}`}
      menuLabel="Markup tools"
      disabled={!documentOpen}
    >
      {(close) => MARKUP_MENU.map((m) => (
        <Fragment key={m.id}>
          {m.sep === true && <div className="menusep" />}
          <button
            className="menuitem"
            role="menuitemradio"
            aria-checked={tool === m.id}
            title={toolTitle(m.id, m.title)}
            onClick={() => { onTool(m.id); close() }}
          >
            <Glyph icon={m.icon} role="inline" filled={tool === m.id} />
            <span className="grow">{m.label}</span>
            {shortcutFor(m.id) !== null && <span className="menukey">{shortcutFor(m.id)}</span>}
          </button>
        </Fragment>
      ))}
    </MenuButton>
  )

  const done = (title: string, after: () => void) => (
    <button className="docktakeoff done" title={title} aria-label="Done" onClick={after}>
      <Glyph icon={Check} role="inline" />
      <span className="docklabel">Done</span>
    </button>
  )

  const selecting = selection !== undefined && selection.count > 0 && (tool === 'pan' || tool === 'select')
  const drawing = TAKEOFF_TOOLS.has(tool)
  const marking = MARKUP_MENU_IDS.has(tool)
  const settingScale = tool === 'calibrate' || tool === 'scale-region'

  let middle: React.ReactNode
  if (drawing) {
    const total = active === null ? null : scopeTotal?.(active.id) ?? null
    const kinds: string[] = active === null
      ? (tool === 'area' || tool === 'cutout' ? ['area', 'cutout'] : [tool])
      : countableKinds(active.scopeType)
    const setup = SETUP.find((s) => s.id === tool)
    middle = (
      <>
        <MenuButton
          className={active === null ? 'dockscope muted' : 'dockscope'}
          style={active === null ? undefined : { '--sc': active.color } as React.CSSProperties}
          face={(
            <>
              <span className="scopedot" aria-hidden="true" />
              <span className="dockscopename">{active?.label ?? 'Choose a scope'}</span>
              {total !== null && <span className="dockscopeqty">{total}</span>}
            </>
          )}
          title={active === null ? 'Choose the scope this lands in' : `${active.label} — ${scopeProductLabel(active)}. Switch scope or set it up`}
          menuLabel="Scope"
          menuClass="scopemenu"
          role="listbox"
        >
          {(close) => (
            <>
              {active?.scopeType === 'area' && (
                <>
                  {SETUP.map((s) => (
                    <button
                      key={s.id}
                      className="menuitem"
                      role="option"
                      aria-selected={tool === s.id}
                      title={s.title}
                      onClick={() => { onTool(s.id); close() }}
                    >
                      <Glyph icon={s.icon} role="inline" filled={tool === s.id} />
                      <span className="grow">{s.label}</span>
                      {shortcutFor(s.id) !== null && <span className="menukey">{shortcutFor(s.id)}</span>}
                    </button>
                  ))}
                  <div className="menusep" />
                </>
              )}
              {scopeRows(close, pickScope, activeScope)}
            </>
          )}
        </MenuButton>
        {tracing && options !== undefined
          ? options
          : setup !== undefined
            ? button(setup)
            : kinds.length > 1
              ? (
                <div className="dockseg" role="group" aria-label="Takeoff tool">
                  {TOOLS.filter((t) => kinds.includes(t.id)).map((t) => button(t))}
                </div>
              )
              : null}
        {/* Mid-trace, Enter finishes; the segment control carries its own hint. */}
        {tracing
          ? options === undefined && <span className="dockhint">Enter to finish</span>
          : done('Leave takeoff (Esc)', () => { onTakeoff(false); onTool('pan') })}
      </>
    )
  } else if (marking) {
    middle = (
      <>
        {markupMenu}
        {options}
        {done('Put the tool down (Esc)', () => onTool('pan'))}
      </>
    )
  } else if (settingScale) {
    middle = (
      <>
        <span className="dockhint">{tool === 'calibrate' ? 'Draw along a length you know' : 'Drag a box around the detail'}</span>
        {done('Put the tool down (Esc)', () => onTool('pan'))}
      </>
    )
  } else if (selecting) {
    const sel = selection
    middle = (
      <>
        <span className="dockcount">{sel.count} selected</span>
        {options}
        <MenuButton
          face={<><Glyph icon={Move} role="inline" /><span className="docklabel">Move to</span></>}
          label="Move to"
          title="Move the selection into another scope"
          menuLabel="Move to scope"
          menuClass="scopemenu"
          role="listbox"
        >
          {(close) => (
            <>
              {scopeRows(close, (id) => sel.onMove(id), null)}
              <div className="menusep" />
              <button className="menuitem" onClick={() => { sel.onMove(null); close() }}>
                <span className="scopedot" aria-hidden="true" />
                <span className="grow">No scope</span>
              </button>
            </>
          )}
        </MenuButton>
        <button className="dockbtn" aria-label="Delete" title="Delete the selection (Del)" onClick={sel.onDelete}>
          <Glyph icon={Trash2} role="inline" />
          <span className="docklabel">Delete</span>
        </button>
      </>
    )
  } else {
    middle = (
      <>
        {markupMenu}
        <MenuButton
          className="docktakeoff"
          face={<><Glyph icon={Crosshair} role="inline" /><span className="docklabel">Take off</span></>}
          label="Take off"
          title={offTitle('Take off: choose the scope to draw into')}
          menuLabel="Take off into"
          menuClass="scopemenu"
          role="listbox"
          disabled={!documentOpen}
        >
          {(close) => (
            <>
              {/* A takeoff still in force with no tool in hand: carry on in it. */}
              {takeoff && active !== null && (
                <>
                  <button className="menuitem" onClick={() => { onTakeoff(false); close() }}>
                    <Glyph icon={Check} role="inline" /><span className="grow">Leave takeoff</span>
                  </button>
                  <div className="menusep" />
                </>
              )}
              {scopeRows(close, pickScope, null)}
            </>
          )}
        </MenuButton>
      </>
    )
  }

  return (
    <div className="dockpart dockwork" role="toolbar" aria-label="Tools">
      <div className="dockseg" role="group" aria-label="View">
        {VIEW_TOOLS.map((t) => button(t))}
      </div>
      <span className="dockrule" aria-hidden="true" />
      {middle}
    </div>
  )
}

// -------------------------------------------------------- document pill --

/**
 * The scales on this sheet, and the two half-finished gestures that end here.
 *
 * Everything about ONE sheet's scale reaches the drawing through the pill that
 * reads it, so the pill is where each of these lives:
 *   - the regions, listed under the page scale as its small print;
 *   - a region just drawn and not yet given a scale — the control stays open
 *     with the picker until it is;
 *   - a reference line just drawn and not yet given a length — likewise.
 * Each of the last two was a dialog over the drawing, scrimming the very box
 * or line it was asking about.
 */
export interface SheetScaleRegions {
  list: readonly ScaleRegion[]
  /** Regions that overlap another at a different scale, by id. */
  conflicting: ReadonlySet<string>
  onDelete: (id: string) => void
  /** The region tool is in hand: the list stays open beside the drawing. */
  toolActive: boolean
  /** Put the region tool down. */
  onDone: () => void
}

export interface PendingRegionEntry {
  onApply: (feetPerPoint: number, source: string, label: string) => void
  onCancel: () => void
}

export interface DocumentPillProps {
  page: number
  pageCount: number
  onPage: (index: number) => void
  /** Feet per PDF point, or null when this sheet is not calibrated. */
  feetPerPoint: number | null
  onPreset: (p: ScalePreset) => void
  onCalibrate: () => void
  /** Pick up the region tool, for the sheet that carries more than one scale. */
  onDrawRegion?: () => void
  /** Apply this sheet's scale to every sheet in the document. */
  onApplyToAll?: () => void
  /** Scale regions on this sheet. Absent means none and no way to make one. */
  regions?: SheetScaleRegions
  /**
   * How many regions the sheet carries, for a caller that has the count and
   * not the list. `regions` supersedes it; this is the readout alone.
   */
  regionCount?: number
  /**
   * A reference line drawn and waiting for its real length. While set, the
   * scale control is held open on the entry and nothing else can dismiss it.
   */
  calibration?: CalibrationEntryProps
  /** A region drawn and waiting for its scale. Same standing as `calibration`. */
  pendingRegion?: PendingRegionEntry
  zoom: number
  onZoom: (z: number) => void
  onFitPage: () => void
  onFitWidth: () => void
  /** Arm a one-drag zoom to a box (Z). Absent hides the item. */
  onZoomBox?: () => void
  /** Turn the open sheet a quarter turn: 1 clockwise, -1 counterclockwise. */
  onRotate?: (delta: 1 | -1) => void
  /** Drawing colours (drawingColors.ts): the one in force and how to pick another. Absent hides them. */
  drawingColors?: { value: DrawingColors; onPick: (v: DrawingColors) => void }
}

export function DocumentPill({
  page, pageCount, onPage, feetPerPoint, onPreset, onCalibrate, onDrawRegion, onApplyToAll,
  regions, regionCount: countOnly = 0, calibration, pendingRegion, zoom, onZoom, onFitPage, onFitWidth, onZoomBox, onRotate,
  drawingColors,
}: DocumentPillProps) {
  const [scaleOpen, setScaleOpen] = useState(false)
  const [allScales, setAllScales] = useState(false)
  const [viewOpen, setViewOpen] = useState(false)
  /*
   * PINNED: the control is open because a gesture is half-finished, and a
   * click elsewhere must not close it — closing would throw away the line or
   * the box just drawn. Cancel, Escape inside it, and Apply are the ways out.
   * With the region tool in hand it is pinned too, so the list of regions is
   * beside the box being drawn rather than under a menu nobody reopens.
   */
  const pinned = calibration !== undefined || pendingRegion !== undefined || regions?.toolActive === true
  const open = pinned || scaleOpen
  const scaleRef = useDismiss(scaleOpen && !pinned, () => setScaleOpen(false))
  const viewRef = useDismiss(viewOpen, () => setViewOpen(false))
  /*
   * The scale menu is anchored `right: 0` — right for a pill at the right of
   * the viewport, and two-thirds off screen once the dock wraps and this pill
   * lands at the left. Re-measured when the full list is disclosed, since the
   * menu grows and the shift that fitted the short one may not fit the long.
   */
  const scaleClamp = useClampedPopover<HTMLDivElement>(open, [allScales, pinned])
  const viewClamp = useClampedPopover<HTMLDivElement>(viewOpen)

  const current = feetPerPoint === null ? null : matchPreset(feetPerPoint)
  const empty = pageCount === 0
  const regionCount = regions?.list.length ?? countOnly

  return (
    <div className="dockpart docksheet" role="group" aria-label="Sheet, zoom and scale">
      {/*
        Which sheet, how big, at what scale — where you ARE, on one surface
        (board 1, 2026-09-18). The scale had a surface of its own for one
        control; it describes the sheet, so it sits with the sheet. Page nav
        is used between every markup; the zoom is a stepper around a value
        whose menu holds the presets and both fits; the fit-sheet button
        stands beside it because it is the one pressed most.
      */}
      <button
        className="dockbtn dockicon"
        title="Previous sheet"
        aria-label="Previous sheet"
        disabled={empty || page <= 0}
        onClick={() => onPage(page - 1)}
      ><Glyph icon={ChevronDown} role="inline" style={{ transform: 'rotate(90deg)' }} /></button>
      <span className={empty ? 'dockvalue off' : 'dockvalue'}>{empty ? '— / —' : `${page + 1} / ${pageCount}`}</span>
      <button
        className="dockbtn dockicon"
        title="Next sheet"
        aria-label="Next sheet"
        disabled={empty || page >= pageCount - 1}
        onClick={() => onPage(page + 1)}
      ><Glyph icon={ChevronRight} role="inline" /></button>

      <span className="dockrule zoomrule" aria-hidden="true" />

      <div ref={viewRef} className="dockmenuwrapzoom" style={{ position: 'relative' }}>
        <button
          className="dockvalue dockzoom"
          aria-haspopup="menu"
          aria-expanded={viewOpen}
          title="Zoom and fit"
          disabled={empty}
          onClick={() => setViewOpen((v) => !v)}
        >
          {empty ? '—' : `${Math.round(zoom * 100)}%`}
          <Glyph icon={ChevronDown} role="small" style={{ transform: 'rotate(180deg)' }} />
        </button>
        {viewOpen && (
          <div className="dockmenu right" role="menu" ref={viewClamp.ref} style={viewClamp.style}>
            <button className="menuitem" role="menuitem" onClick={() => { onFitPage(); setViewOpen(false) }}>
              <Glyph icon={Maximize} role="inline" />
              <span className="grow">Fit sheet</span>
              <span className="hint">Ctrl+0</span>
            </button>
            <button className="menuitem" role="menuitem" onClick={() => { onFitWidth(); setViewOpen(false) }}>
              <Glyph icon={StretchHorizontal} role="inline" />
              <span className="grow">Fit width</span>
              <span className="hint">Ctrl+1</span>
            </button>
            {onZoomBox !== undefined && (
              <button className="menuitem" role="menuitem" onClick={() => { setViewOpen(false); onZoomBox() }}>
                <Glyph icon={Crop} role="inline" />
                <span className="grow">Zoom to a box</span>
                <span className="hint">Z</span>
              </button>
            )}
            {onRotate !== undefined && (
              <>
                <div className="menusep" />
                <button className="menuitem" role="menuitem" onClick={() => { setViewOpen(false); onRotate(1) }}>
                  <Glyph icon={RotateSheetCw} role="inline" />
                  <span className="grow">Rotate sheet clockwise</span>
                </button>
                <button className="menuitem" role="menuitem" onClick={() => { setViewOpen(false); onRotate(-1) }}>
                  <Glyph icon={RotateSheetCcw} role="inline" />
                  <span className="grow">Rotate sheet counterclockwise</span>
                </button>
              </>
            )}
            {/* The steppers, once the Compact tier has taken them off the surface. */}
            <div className="menusep" />
            <button className="menuitem" role="menuitem" onClick={() => { onZoom(zoom * 1.25); setViewOpen(false) }}>
              <Glyph icon={Plus} role="inline" />
              <span className="grow">Zoom in</span>
              <span className="hint">Ctrl+=</span>
            </button>
            <button className="menuitem" role="menuitem" onClick={() => { onZoom(zoom / 1.25); setViewOpen(false) }}>
              <Glyph icon={Minus} role="inline" />
              <span className="grow">Zoom out</span>
              <span className="hint">Ctrl+-</span>
            </button>
            <div className="menusep" />
            {[0.5, 1, 2, 4].map((z) => (
              <button
                key={z}
                className="menuitem"
                role="menuitemradio"
                aria-checked={Math.abs(zoom - z) < 0.005}
                onClick={() => { onZoom(z); setViewOpen(false) }}
              ><span className="grow">{z * 100}%</span></button>
            ))}
            {drawingColors !== undefined && <DrawingColorItems {...drawingColors} onDone={() => setViewOpen(false)} />}
          </div>
        )}
      </div>
      <span className="dockrule" aria-hidden="true" />

      {/*
        Scale is a control, not a readout. The Qt build had 26 named presets
        and this had calibrate-from-drawing only, which meant measuring a line
        and typing a dimension on every sheet of a 110-sheet set to learn
        something the title block already says.

        The wrapper stays in the row at every tier — a pinned entry anchors
        to it — while the Minimum tier hides the button and the overflow's
        "Scale…" opens the same flyout.
      */}
      <div ref={scaleRef} className={pinned ? 'dockscalewrap pinned' : 'dockscalewrap'} style={{ position: 'relative' }}>
        <button
          className={`dockscale${feetPerPoint === null && !empty ? ' unset' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={empty && !pinned}
          title={empty
            ? 'Open a drawing first'
            : regionCount > 0
              ? `Drawing scale — ${regionCount} region${regionCount === 1 ? '' : 's'} at other scales`
              : 'Drawing scale'}
          onClick={() => { if (!pinned) setScaleOpen((v) => !v) }}
        >
          <Glyph icon={Ruler} role="inline" />
          <span className="dockscalefull">
            {empty ? 'Scale' : feetPerPoint === null ? 'No scale' : scaleLabel(feetPerPoint)}
            {/* Counted, briefly: "+2" says the sheet holds scales this
                button is not showing; the tooltip says what. */}
            {regionCount > 0 && <span className="dockscaleregions">{' '}+{regionCount}</span>}
          </span>
          <span className="dockscaleshort">
            {empty ? 'Scale' : feetPerPoint === null ? 'No scale' : scaleLabel(feetPerPoint).split(' =')[0]}
          </span>
          <Glyph icon={ChevronDown} role="small" style={{ transform: 'rotate(180deg)' }} />
        </button>
        {open && (
          <div
            className={`dockmenu right scalemenu${pinned ? ' entry' : ''}`}
            role="dialog"
            aria-label="Page scale"
            ref={scaleClamp.ref}
            style={scaleClamp.style}
          >
            {calibration !== undefined && <CalibrationEntry {...calibration} />}

            {calibration === undefined && pendingRegion !== undefined && (
              <ScalePicker
                target="this region"
                current={null}
                withLabel
                onCancel={pendingRegion.onCancel}
                onApply={pendingRegion.onApply}
              />
            )}

            {calibration === undefined && pendingRegion === undefined && regions?.toolActive === true && (
              <RegionList
                pageScale={feetPerPoint}
                regions={regions.list}
                conflicting={regions.conflicting}
                onDelete={regions.onDelete}
                toolActive
                onClose={regions.onDone}
              />
            )}

            {!pinned && (
              <>
                <div className="scopemenuhead">
                  <span className="scopemenuname">Page scale</span>
                  <span className="menuhead">
                    {pageCount === 0 ? 'No document' : `Applies to page ${page + 1}`}
                  </span>
                </div>

                {/*
                  The ONLY way to calibrate. It used to be this and a tool in the
                  takeoff row — two controls doing one job, one of them sitting
                  among the drawing tools where it read as a way to draw.
                */}
                <button
                  className="menuitem raised"
                  onClick={() => { onCalibrate(); setScaleOpen(false) }}
                >
                  <Glyph icon={Ruler} role="row" />
                  <span className="grow">Calibrate from the drawing…</span>
                  <span className="hint">measure a known length</span>
                </button>
                {onDrawRegion !== undefined && (
                  <button
                    className="menuitem"
                    onClick={() => { onDrawRegion(); setScaleOpen(false) }}
                  >
                    <Glyph icon={Crop} role="row" />
                    <span className="grow">Draw a scale region…</span>
                    <span className="hint">a detail at another scale</span>
                  </button>
                )}

                {/*
                  Four scales, not twenty-six.
                  These are what a commercial interiors set is actually drawn at,
                  and a grid of four is a glance where a scrolling list of
                  twenty-six is a search. The rest stay one click further in.
                */}
                <div className="menuhead">Common scales</div>
                <div className="scalegrid">
                  {COMMON_SCALES.map((id) => {
                    const preset = SCALE_PRESETS.find((x) => x.id === id)
                    if (preset === undefined) return null
                    return (
                      <button
                        key={id}
                        className={`scalechip${preset.id === current?.id ? ' active' : ''}`}
                        onClick={() => { onPreset(preset); setScaleOpen(false) }}
                      >{preset.label}</button>
                    )
                  })}
                </div>

                <div className="menusep" />
                <button className="menuitem" onClick={() => setAllScales((v) => !v)}>
                  <span className="grow">{allScales ? 'Hide' : 'All'} {SCALE_PRESETS.length} scales</span>
                  <Glyph icon={ChevronDown} role="small" style={allScales ? { transform: 'rotate(180deg)' } : undefined} />
                </button>
                {allScales && presetGroups().map((g) => (
                  <div key={g.system}>
                    <div className="menuhead">{g.label}</div>
                    {g.presets.map((preset) => (
                      <button
                        key={preset.id}
                        className="menuitem"
                        aria-checked={preset.id === current?.id}
                        role="menuitemradio"
                        onClick={() => { onPreset(preset); setScaleOpen(false) }}
                      >
                        <span className="grow" style={{ fontFamily: 'var(--ads-mono)' }}>{preset.label}</span>
                        {preset.id === current?.id && <Glyph icon={Check} role="small" />}
                      </button>
                    ))}
                  </div>
                ))}

                {/* The regions, as the page scale's small print. */}
                {regions !== undefined && regions.list.length > 0 && (
                  <>
                    <div className="menusep" />
                    <RegionList
                      pageScale={feetPerPoint}
                      regions={regions.list}
                      conflicting={regions.conflicting}
                      onDelete={regions.onDelete}
                    />
                  </>
                )}

                {onApplyToAll !== undefined && feetPerPoint !== null && (
                  <>
                    <div className="menusep" />
                    <button className="menuitem" onClick={() => { onApplyToAll(); setScaleOpen(false) }}>
                      <Glyph icon={Check} role="inline" />
                      <span className="grow">Apply to every sheet</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

    </div>
  )
}

/** Drawing colours as radio items, under their own heading (drawingColors.ts). */
function DrawingColorItems({ value, onPick, onDone }: { value: DrawingColors; onPick: (v: DrawingColors) => void; onDone: () => void }) {
  return (
    <>
      <div className="menusep" />
      <div className="menuhead" role="presentation">Drawing colours</div>
      {DRAWING_COLOR_CHOICES.map((c) => (
        <button
          key={c.value}
          className="menuitem"
          role="menuitemradio"
          aria-checked={value === c.value}
          onClick={() => { onPick(c.value); onDone() }}
        ><span className="drawswatch" data-mode={c.value} aria-hidden="true" /><span className="grow">{c.label}</span></button>
      ))}
    </>
  )
}

// ---------------------------------------------------------------- dock --

/**
 * The bar: the tools, a divider, then the sheet. One surface; the groups
 * inside it are layout, not islands.
 *
 * `pinned` is a half-finished gesture in the scale control — a reference
 * line waiting for its length, a box waiting for its scale. While it holds,
 * the tools dim and stop taking clicks: a tool picked mid-gesture would draw
 * into a sheet whose scale is about to change.
 */
export function Dock({ left, right, pinned = false }: {
  left: React.ReactNode
  right: React.ReactNode
  pinned?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  /*
   * AS NARROW AS IT CAN BE, AND NEVER CLIPPED. The bar is the width of what
   * it holds; when the drawing is narrower than that, it gives up the least
   * needed words first, one step at a time, measured rather than guessed
   * from a breakpoint (a scope name or a scale label changes the width more
   * than any pane does). Decided before paint, so it never shows clipped.
   */
  const fit = useCallback(() => {
    const el = ref.current
    if (el === null) return
    for (const step of FIT_STEPS) {
      el.dataset['fit'] = step
      if (!dockOverflows(el)) return
    }
  }, [])
  useLayoutEffect(fit)
  useEffect(() => {
    const room = ref.current?.parentElement
    if (room == null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(room)
    return () => ro.disconnect()
  }, [fit])
  return (
    <div ref={ref} className="dock" data-pinned={pinned || undefined}>
      {left}
      <span className="dockrule" aria-hidden="true" />
      {right}
    </div>
  )
}

/**
 * What the bar gives up when the drawing is narrow, in order: 0 nothing; 1
 * the Pan and Select words and the scale's long form; 2 every button's word
 * and the hints; 3 the scope's total and the scale's short form; 4 the page
 * arrows (PgUp, PgDn) and the swatches shrink; 5 the zoom (Ctrl+wheel); 6
 * the sheet number; 7 the menu chevrons (the buttons still open their
 * menus); 8 the colours other than the one in use, and the dividers.
 * Tooltips name every control at every step.
 */
const FIT_STEPS = ['0', '1', '2', '3', '4', '5', '6', '7', '8'] as const

/**
 * Whether the bar holds more than it shows: any control of it, outside its
 * menus, reaching past either end. Measured on the controls rather than
 * scrollWidth, which does not count what spills out at the left.
 */
export function dockOverflows(dock: HTMLElement): boolean {
  const d = dock.getBoundingClientRect()
  for (const el of Array.from(dock.querySelectorAll<HTMLElement>('button, .dockhint, .dockcount'))) {
    if (el.closest('.dockmenu') !== null) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0) continue
    // Inside the bar's 4px padding, with a pixel to spare: fonts differ by a pixel between machines.
    if (r.left < d.left + 3 || r.right > d.right - 3) return true
  }
  return false
}

/** Re-exported so callers do not need a second import for the preset type. */
export type { ScalePreset }
export { SCALE_PRESETS }
