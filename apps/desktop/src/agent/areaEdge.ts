/**
 * Whether a point lies on one of an area's edges (its outline or a hole's),
 * within ON_EDGE_POINTS page points: what a point picked on a drawn line
 * reads as (#236). Rings and the point are normalized [0,1]; the page size
 * in points makes the tolerance the same on every sheet.
 */
type P = { x: number; y: number }

export const ON_EDGE_POINTS = 1.5

export function onAreaEdge(rings: ReadonlyArray<ReadonlyArray<P>>, p: P, page: { width: number; height: number }): boolean {
  const w = page.width > 0 ? page.width : 1, h = page.height > 0 ? page.height : 1
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!
      const ax = a.x * w, ay = a.y * h, dx = (b.x - a.x) * w, dy = (b.y - a.y) * h
      const L2 = dx * dx + dy * dy
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x * w - ax) * dx + (p.y * h - ay) * dy) / L2)) : 0
      if (Math.hypot(ax + dx * t - p.x * w, ay + dy * t - p.y * h) <= ON_EDGE_POINTS) return true
    }
  }
  return false
}
