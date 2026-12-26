import { describe, expect, it } from 'vitest'
import { AGENT_COLORS, type Agent, type SheetOffer } from './roster.js'
import { askSheet, liveOffers, takeSheet } from './SheetOffers.js'

const FILE = 'C:\\Jobs\\Tower.pdf'
const agent = (offer: SheetOffer | null, over: Partial<Agent> = {}): Agent => ({
  id: 'a', name: 'Claude', app: 'Claude', task: null, color: AGENT_COLORS[0]!, state: 'idle', waitingFor: null, ended: null,
  wrote: [], guestIn: [], activity: null, current: null, since: 0, seenAt: 0, collapsed: true, offer, ...over,
})
const offer = { file: FILE, page: 4, sheet: 'A6.01', title: 'REFLECTED CEILING PLAN' }

describe('sheets offered to the person', () => {
  it('shows an offer for another sheet or another PDF, not for the sheet on screen', () => {
    const tabs = [{ file: FILE }]
    expect(liveOffers([agent(offer)], tabs, { file: FILE, page: 0 })).toHaveLength(1)
    expect(liveOffers([agent(offer)], tabs, { file: 'C:\\Jobs\\Mine.pdf', page: 4 })).toHaveLength(1)
    expect(liveOffers([agent(offer)], tabs, null)).toHaveLength(1)
    expect(liveOffers([agent(offer)], tabs, { file: 'c:/jobs/tower.pdf', page: 4 })).toHaveLength(0)
    expect(liveOffers([agent(null)], tabs, null)).toHaveLength(0)
  })

  it('drops an offer whose PDF was closed, and keeps one whose session has finished', () => {
    expect(liveOffers([agent(offer)], [], null)).toHaveLength(0)
    expect(liveOffers([agent(offer, { state: 'gone' })], [{ file: FILE }], null)).toHaveLength(1)
  })

  it('hands the sheet to its PDF once', () => {
    askSheet(FILE, 4)
    expect(takeSheet('c:/jobs/other.pdf')).toBeUndefined()
    expect(takeSheet('c:/jobs/tower.pdf')).toBe(4)
    expect(takeSheet(FILE)).toBeUndefined()
  })
})
