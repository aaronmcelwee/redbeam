/**
 * Which document tabs show in the strip, and which go behind `+N`.
 *
 * Tabs keep their natural width (see DocumentTabStrip), so a strip only holds
 * so many. They fill in order from the left, but the active tab ALWAYS shows:
 * picking a PDF from the `+N` list used to leave it tucked behind `+N`, with
 * no tab lit at all, because the strip showed a fixed prefix whatever was
 * active (Aaron, 2026-12-07).
 *
 * The active tab's width is set aside first, then the others fill the rest in
 * order and stop at the first that does not fit, so the strip stays a prefix
 * of the list plus, at most, the active tab at its end.
 */
export function visibleTabs(widths: readonly number[], budget: number, active: number): boolean[] {
  const shown = widths.map(() => false)
  if (widths.length === 0) return shown
  const a = active >= 0 && active < widths.length ? active : -1
  let used = a >= 0 ? widths[a]! : 0
  if (a >= 0) shown[a] = true
  for (let i = 0; i < widths.length; i++) {
    if (i === a) continue
    // The first tab always shows when nothing is active, as it did before.
    if (used + widths[i]! > budget && (a >= 0 || i > 0)) break
    used += widths[i]!
    shown[i] = true
  }
  return shown
}
