/**
 * "Claude wants to show you A6.01", with a Go button.
 *
 * Aaron, 2026-12-26, issue #301: an agent asked to put a sheet in front of
 * the person could not, because a session never moves their view. It still
 * does not. It offers, and the person's click on Go is what turns the page
 * and, for another PDF, the tab. An offer stays until it is taken, closed,
 * replaced by the same session's next one, or the person gets there on their
 * own. It never takes the keyboard.
 */
import { useEffect } from 'react'
import { Glyph, X } from '../shell/icons.js'
import { samePath } from '../lightTabs.js'
import { tint, useAgents, type AgentTabItem } from './AgentTabs.js'
import { roster, type Agent, type SheetOffer } from './roster.js'
import './agents.css'

/** The offers to show: those whose PDF is still open, less any for the sheet already on screen. */
export function liveOffers(
  agents: readonly Agent[], tabs: readonly { file: string }[], at: { file: string; page: number } | null,
): Array<{ agent: Agent; offer: SheetOffer }> {
  return agents.flatMap((agent) => {
    const offer = agent.offer ?? null
    if (offer === null || !tabs.some((t) => samePath(t.file, offer.file)) || isAt(offer, at)) return []
    return [{ agent, offer }]
  })
}

const isAt = (offer: SheetOffer, at: { file: string; page: number } | null): boolean =>
  at !== null && at.page === offer.page && samePath(at.file, offer.file)

/** Sheets the person pressed Go for, by PDF, until that PDF is on screen to turn to them. */
const goingTo = new Map<string, number>()
const fold = (file: string): string => file.replace(/\//g, '\\').toLowerCase()
export const askSheet = (file: string, page: number): void => { goingTo.set(fold(file), page) }
export const takeSheet = (file: string): number | undefined => {
  const page = goingTo.get(fold(file))
  goingTo.delete(fold(file))
  return page
}

export function SheetOffers({ tabs, at, onGo }: {
  tabs: readonly AgentTabItem[]
  /** The PDF and sheet on screen; null on the start page. */
  at: { file: string; page: number } | null
  onGo: (file: string, page: number) => void
}) {
  const agents = useAgents()
  // Got there without the button: the offer is answered, and does not come back when they turn away.
  useEffect(() => {
    for (const a of agents) if (a.offer != null && isAt(a.offer, at)) roster.offerSheet(a.id, null)
  }, [agents, at?.file, at?.page])
  const offers = liveOffers(agents, tabs, at)
  if (offers.length === 0) return null
  return (
    <>
      {offers.map(({ agent, offer }) => {
        const otherPdf = at === null || !samePath(at.file, offer.file)
        const pdf = tabs.find((t) => samePath(t.file, offer.file))?.name ?? offer.file
        return (
          <div key={agent.id} className="sheetoffer" data-sheet-notice="" role="status" style={tint(agent)}>
            <div className="sheetoffer-text">
              <div className="sheetoffer-who"><span className="agentdot" aria-hidden="true" /><span>{agent.name} wants to show you</span></div>
              <div className="sheetoffer-sheet" title={`${offer.sheet} ${offer.title}`.trim()}><strong>{offer.sheet}</strong> {offer.title}</div>
              {otherPdf && <div className="sheetoffer-pdf" title={offer.file}>in {pdf}</div>}
            </div>
            <button
              type="button" className="primarybtn" aria-label={`Go to ${offer.sheet}`}
              onClick={() => { roster.offerSheet(agent.id, null); onGo(offer.file, offer.page) }}
            >Go</button>
            <button type="button" className="sheetoffer-close" aria-label="Close" onClick={() => roster.offerSheet(agent.id, null)}>
              <Glyph icon={X} role="small" />
            </button>
          </div>
        )
      })}
    </>
  )
}
