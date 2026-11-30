/**
 * Ask once before something big goes: "Delete C6 Platform baffle and its 16
 * markups?" A ContentDialog in WinUI terms: a title, one sentence on what
 * happens and how to get it back, a danger action and Cancel. Enter confirms,
 * Escape cancels, focus starts on Cancel so a stray Enter from the row that
 * opened it does nothing it should not.
 */
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useReturnFocus } from '../returnFocus.js'
import { useFocusTrap } from './focusTrap.js'
import { Glyph, Trash2 } from './icons.js'
import '../report/report.css'

export interface ConfirmRequest {
  title: string
  body: string
  action: string
  onConfirm: () => void
}

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const open = request !== null
  useReturnFocus(open)
  const trap = useFocusTrap<HTMLDivElement>(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])
  if (request === null) return null
  const confirm = () => { onClose(); request.onConfirm() }
  return createPortal(
    <div className="rpt" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="rpt-card confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" ref={trap}>
        <header className="rpt-head">
          <span className="rpt-mark danger" aria-hidden="true"><Glyph icon={Trash2} role="inline" /></span>
          <div className="rpt-headtext">
            <h2 id="confirm-title">{request.title}</h2>
            <p id="confirm-body">{request.body}</p>
          </div>
        </header>
        <div className="rpt-actions">
          <span className="grow" />
          <button type="button" className="rpt-btn primary danger" onClick={confirm}>{request.action}</button>
          <button type="button" className="rpt-btn" onClick={onClose} autoFocus>Cancel</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
