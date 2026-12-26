#!/usr/bin/env node
/**
 * UI sweep: the real app, every main surface, screenshotted and checked.
 *
 *   npm run test:ui                     (from the repo root)
 *   node apps/desktop/tools/ui-sweep/sweep.mjs [--keep-going] [--only <step>]
 *
 * Why it exists. 0.3.47 to 0.3.49 shipped with the Light window's text near
 * white on near white, and nothing in CI looked at the app. This runs the
 * actual App, not the harness, in Chromium with Tauri faked (tauri-mock.js)
 * and a small drawing set (fixtures/ui/sweep.pdf), walks every surface a
 * person reaches, and fails on what a person would call broken:
 *
 *   - text below WCAG AA contrast, and buttons with no name (axe-core);
 *   - a menu that opens empty, or a popover that hangs off the window;
 *   - a menu, picker or panel that Escape does not close;
 *   - a scroller the wheel does not scroll (Settings did not, 0.3.22-0.3.50);
 *   - thumbnails stretched to fill a short set;
 *   - an uncaught error.
 *
 * Every step runs twice: on the opaque window (Windows 10, the browser) and
 * over Windows 11's Mica, where the chrome is transparent over the dark
 * glass the window is pinned to (0.3.50). Screenshots of both land in
 * apps/desktop/ui-sweep-out/, which CI keeps as an artifact: look at them
 * when a release changes the chrome.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const desktop = resolve(here, '../..')
const root = resolve(desktop, '../..')
const out = join(desktop, 'ui-sweep-out')
const require = createRequire(import.meta.url)
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const PDF = readFileSync(join(root, 'fixtures/ui/sweep.pdf'))
const HELD_PDF = readFileSync(join(root, 'fixtures/ui/held.pdf'))
const BLUEBEAM_PDF = readFileSync(join(root, 'fixtures/ui/bluebeam.pdf'))
const PORT = Number(process.env.RB_SWEEP_PORT ?? 5199)
const BASE = `http://localhost:${PORT}/`
const FILE = 'C:\\Jobs\\Sweep\\Sweep set.pdf'
const view = (file) => `${BASE}?view=${encodeURIComponent(file)}`

const args = process.argv.slice(2)
const keepGoing = args.includes('--keep-going')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null

/** The Mica colour DWM paints behind a window pinned Dark (Mica Alt, dark). */
// What DWM draws behind transparent chrome: Mica tinted dark or light by the window theme.
const MICA = { dark: process.env.RB_SWEEP_MICA ?? '#202020', light: process.env.RB_SWEEP_MICA_LIGHT ?? '#F3F3F3' }

// ------------------------------------------------------------- checks --

/** Everything wrong on screen right now, as sentences. */
async function inspect(page) {
  const problems = []
  await page.evaluate(AXE)
  const axe = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, {
      runOnly: ['color-contrast', 'button-name'],
      resultTypes: ['violations'],
    })
    return r.violations.flatMap((v) => v.nodes.map((n) =>
      `${v.id}: ${(n.any[0]?.message ?? v.help).replace(/\s+/g, ' ').slice(0, 140)} at ${n.target.join(' ')}`))
  })
  problems.push(...axe)
  problems.push(...await page.evaluate(ownContrast))
  problems.push(...await page.evaluate(() => {
    const found = []
    const shown = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
    }
    const name = (el) => (el.getAttribute('aria-label') ?? el.className ?? el.tagName).toString().slice(0, 40)
    // A listbox may be empty (no recent files); a menu that opens may not.
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (!shown(menu)) continue
      const items = [...menu.querySelectorAll('[role^="menuitem"], [role="option"], button')].filter(shown)
      if (items.length === 0) found.push(`empty menu: ${name(menu)} opened with nothing in it`)
    }
    for (const pop of document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"]')) {
      if (!shown(pop)) continue
      const r = pop.getBoundingClientRect()
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
        found.push(`off-window: ${name(pop)} at ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)} in ${innerWidth}x${innerHeight}`)
      }
    }
    // The dock is one bar, one row: nothing in it spills past its ends or onto a second line.
    const dock = [...document.querySelectorAll('.dock')].find(shown)
    if (dock !== undefined) {
      const d = dock.getBoundingClientRect()
      if (d.height > 41) found.push(`the dock is ${Math.round(d.height)} px tall; it is one 40 px row`)
      for (const el of dock.querySelectorAll('button, .dockhint, .dockcount')) {
        if (!shown(el) || el.closest('.dockmenu') !== null) continue
        const r = el.getBoundingClientRect()
        if (r.left < d.left - 1 || r.right > d.right + 1) found.push(`the dock clips ${name(el)} (${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(d.left)}-${Math.round(d.right)})`)
      }
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) {
      found.push(`the window scrolls sideways: ${document.documentElement.scrollWidth} px wide in ${innerWidth}`)
    }
    return found
  }))
  return problems
}

/**
 * Contrast the way the window composites it, which axe will not judge.
 *
 * axe gives up ("incomplete") on text whose background is transparent all the
 * way down, and that is exactly the chrome over Mica: in 0.3.49 every pane
 * was transparent over pale glass and axe passed it. This walks each text's
 * ancestors, blending their background colours down to the window's, and
 * holds it to 3:1, the floor below which text stops being readable at a
 * glance (0.3.49's panes measured 1.0:1). axe holds what it can judge to AA.
 * Disabled controls, and rows drawn as off, are exempt, as WCAG has them.
 */
function ownContrast() {
  const parse = (c) => {
    // color-mix() computes to color(srgb r g b / a), channels 0 to 1.
    const s = c.match(/color\(srgb ([^)]+)\)/)
    if (s) {
      const v = s[1].split(/[ /]+/).filter(Boolean).map(Number)
      return [v[0] * 255, v[1] * 255, v[2] * 255, v.length > 3 ? v[3] : 1]
    }
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return [0, 0, 0, 0]
    const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]
  }
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3])
    if (a === 0) return [0, 0, 0, 0]
    return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a)
  }
  const lum = ([r, g, b]) => {
    const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const windowBg = parse(getComputedStyle(document.documentElement).backgroundColor)
  const ground = windowBg[3] === 0 ? [255, 255, 255, 1] : over(windowBg, [255, 255, 255, 1])
  const found = new Map()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t !== null; t = walker.nextNode()) {
    if (t.textContent.trim() === '') continue
    const el = t.parentElement
    if (el === null || el.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"], .off, svg, canvas')) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue
    // Every layer between the text and the window, top first.
    const layers = []
    let opacity = 1
    let pictured = false
    for (let n = el; n !== null; n = n.parentElement) {
      const ns = getComputedStyle(n)
      opacity *= Number(ns.opacity)
      if (ns.backgroundImage !== 'none' && !ns.backgroundImage.startsWith('url("data:image/svg')) {
        // A gradient or a picture: judged by eye in the screenshots, not here.
        if (!ns.backgroundImage.includes('gradient')) { pictured = true; break }
      }
      const bg = parse(ns.backgroundColor)
      if (bg[3] > 0) layers.push(bg)
      if (bg[3] >= 1) break
    }
    if (pictured || opacity < 0.4) continue
    let under = ground
    for (const layer of layers.reverse()) under = over(layer, under)
    const ink = parse(cs.color)
    const seen = over([ink[0], ink[1], ink[2], ink[3] * opacity], under)
    const need = 3
    const got = ratio(seen, under)
    if (got < need) {
      const key = `${el.className}|${cs.color}`
      if (!found.has(key)) found.set(key, `low contrast ${got.toFixed(2)}:1 (needs ${need}) "${t.textContent.trim().slice(0, 30)}" in .${String(el.className).split(' ')[0] || el.tagName}`)
    }
  }
  return [...found.values()].slice(0, 12)
}

// -------------------------------------------------------------- steps --

const button = (page, name) => page.getByRole('button', { name, exact: true })
const row = (page, number) => page.locator('.sheetrow', { hasText: number }).first()

// AI sessions: two chats in one app (one MCP server, two sessions) and one in another.
const AGENTS = [
  { id: 'sweep-claude/7K2', client: 'claude-ai', label: 'Nokia Canada North Campus takeoff' },
  { id: 'sweep-claude/M4Q', client: 'claude-ai', label: 'Level 2 ceilings' },
  { id: 'sweep-chatgpt/9XB', client: 'chatgpt', label: 'Clinic framing session' },
]
const AGENT_FILES = ['C:\\Jobs\\Agents\\Tower A.pdf', 'C:\\Jobs\\Agents\\Tower B.pdf', 'C:\\Jobs\\Agents\\Clinic.pdf']
/** One bridge call from an agent, answered by the window (tauri-mock.js). */
const agentCall = (page, agent, action, params) => page.evaluate(([a, b, c]) => window.__sweepAgent(a, b, c), [agent, action, params ?? {}])
const agentAct = (page, agent, name, params) => agentCall(page, agent, 'invoke_ui_action', { action: name, ...params })
/** The PDF showing: with agents about, others are mounted behind it. */
const shown = (page) => page.locator('.wshost[data-showing="true"]')
/** What the person has in front of them: which tab, which sheet, where the keyboard is. */
const person = (page) => page.evaluate(() => {
  const ws = document.querySelector('.wshost[data-showing="true"]')
  const a = document.activeElement
  return {
    tab: ws?.querySelector('.tab.active .tabname')?.textContent ?? null,
    sheet: ws?.querySelector('.sheetrow[aria-current], .sheetrow.active, .sheetrow[aria-selected="true"]')?.textContent ?? null,
    focus: a === null || a === document.body ? 'body' : `${a.tagName}.${String(a.className).split(' ')[0]}`,
  }
})

/** Open something, check it, and check Escape takes it away again. */
async function opensAndEscapes(page, open, gone, label) {
  await open()
  await page.waitForTimeout(250)
  const problems = await inspect(page)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  if (await page.locator(gone).filter({ visible: true }).count() > 0) problems.push(`Escape left ${label} open`)
  return problems
}

/**
 * Each step leaves the app where the next expects it. A step returns extra
 * problems of its own (on top of `inspect` after it).
 */
const STEPS = [
  ['start', async (page) => { await page.goto(BASE); await page.waitForTimeout(800) }],
  /*
   * The start page with more recents than fit (Aaron, 2026-11-25: the last
   * row was cut off and the version sat on top of a row). The list scrolls
   * in its own region; the page, the header and the footer never move.
   */
  ['start-recents', async (page) => {
    const problems = []
    const long = 'C:\\Users\\estimator\\Team Site - Ramp\\Hyundai Capital\\1 Data\\Client\\261110 - Tender Docs\\'
    const files = Array.from({ length: 24 }, (_, i) => ({
      path: `${long}0${i % 10} - Hyundai Capital - A-MEP IFT 11092026 - BLIND TAKEOFF (${i % 2 === 0 ? 'takeoff' : 'Claude'} ${i}).pdf`,
      at: new Date(Date.now() - (i + 1) * 3600e3).toISOString(),
    }))
    await page.evaluate((v) => localStorage.setItem('redbeam.recent-files', v), JSON.stringify(files))
    await page.goto(BASE)
    await page.locator('.st-row').first().waitFor()
    await page.waitForTimeout(400)
    const box = async () => page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect() ?? null
      const list = document.querySelector('.st-list')
      const rows = [...document.querySelectorAll('.st-row')].map((e) => e.getBoundingClientRect())
      return {
        page: document.querySelector('.startscreen')?.scrollTop ?? -1,
        doc: document.scrollingElement?.scrollTop ?? 0,
        list: list === null ? null : { top: list.scrollTop, h: list.clientHeight, sh: list.scrollHeight },
        listBox: r('.st-list'), foot: r('.st-foot'), head: r('.st-head'), vh: innerHeight,
        lastVisible: rows.filter((b) => b.bottom > 0).at(-1) ?? null,
        tail: document.querySelector('.st-row .st-nametail')?.textContent ?? null,
      }
    })
    const at = await box()
    if (at.list === null || at.list.sh <= at.list.h) problems.push('start-recents: 24 recents should overflow the list region and scroll inside it')
    if (at.foot === null || at.foot.bottom > at.vh + 0.5) problems.push('start-recents: the footer is not inside the window')
    if (at.listBox !== null && at.foot !== null && at.listBox.bottom > at.foot.top + 0.5) problems.push(`start-recents: the list runs under the footer (${Math.round(at.listBox.bottom)} > ${Math.round(at.foot.top)})`)
    if (at.tail === null || !at.tail.includes('(takeoff 0)')) problems.push(`start-recents: a long name should keep its end in view, shows tail ${at.tail ?? 'none'}`)
    await page.mouse.move(at.listBox.left + 40, at.listBox.top + 80)
    await page.mouse.wheel(0, 4000)
    await page.waitForTimeout(500)
    const after = await box()
    if (after.list === null || after.list.top <= 0) problems.push('start-recents: the wheel did not scroll the recents')
    if (after.page !== 0 || after.doc !== 0) problems.push('start-recents: the wheel scrolled the whole page, not the list')
    if (after.head === null || Math.abs(after.head.top - at.head.top) > 0.5) problems.push('start-recents: the header moved when the list scrolled')
    if (after.lastVisible !== null && after.foot !== null && after.lastVisible.bottom > after.foot.top + 0.5) problems.push('start-recents: the last row sits behind the footer')
    problems.push(...await inspect(page))
    await page.evaluate(() => localStorage.removeItem('redbeam.recent-files'))
    return problems
  }],
  ['viewer', async (page) => {
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
  }],
  ['contents-menu', async (page) => {
    await row(page, 'G1.01').click()
    await row(page, 'A1.02').click({ modifiers: ['Shift'] })
    return opensAndEscapes(page, () => row(page, 'A1.02').click({ button: 'right' }), '[role="menu"]', 'the sheet menu')
  }],
  ['set-scale', async (page) => {
    await row(page, 'A6.01').click({ button: 'right' })
    await page.getByRole('menuitem', { name: /Set scale/ }).click()
    await page.waitForTimeout(300)
    const problems = await inspect(page)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
    if (await page.getByRole('button', { name: 'Apply', exact: true }).count() > 0) problems.push('Escape left the scale picker open')
    return problems
  }],
  /*
   * Name sheets from the title block: drag a box round the number, then the
   * title, then read every sheet. Boxes are dragged where the sweep set
   * prints them (bottom right), through the dev hook's view.
   */
  ['title-block', async (page) => {
    await page.getByRole('button', { name: 'Read from title block…' }).click()
    await page.getByRole('dialog', { name: 'Name sheets from the title block' }).waitFor()
    const drag = async (nx0, ny0, nx1, ny1) => {
      const at = await page.evaluate(([a, b, c, d]) => {
        const rb = window.__redbeam
        const v = rb.view(), w = rb.page.width, h = rb.page.height
        const r = document.querySelector('.stage').getBoundingClientRect()
        const s = (nx, ny) => ({ x: r.left + nx * w * v.zoom - v.ox, y: r.top + ny * h * v.zoom - v.oy })
        return [s(a, b), s(c, d)]
      }, [nx0, ny0, nx1, ny1])
      await page.mouse.move(at[0].x, at[0].y)
      await page.mouse.down()
      await page.mouse.move(at[1].x, at[1].y, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(500)
    }
    const problems = []
    await drag(0.82, 0.89, 0.91, 0.94)
    const number = await page.locator('.tbpick-fields dd').first().innerText()
    if (!/^G\d\.\d\d$/.test(number)) problems.push(`title-block: the number box read "${number}"`)
    await page.screenshot({ path: join(out, `${shotPrefix}title-block-1-number.png`) })
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await drag(0.82, 0.845, 0.95, 0.87)
    const title = await page.locator('.tbpick-fields dd').nth(1).innerText()
    if (title.trim() === '' || /Not drawn|No text/.test(title)) problems.push(`title-block: the title box read "${title}"`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}title-block-2-title.png`) })
    await page.getByRole('button', { name: /^Name \d+ sheets$/ }).click()
    await page.waitForTimeout(1500)
    if (await page.locator('.tbpick').count() > 0) problems.push('title-block: the card stayed open after naming')
    if (await page.getByText('Names read from the title block').count() === 0) problems.push('title-block: Contents does not say the names came from the title block')
    return problems
  }],
  ['bookmarks', async (page) => {
    await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click()
    await page.waitForTimeout(300)
  }],
  ['thumbnails', async (page) => {
    await button(page, 'Thumbnails').click()
    await page.waitForTimeout(2500)
    return page.evaluate(() => {
      const t = document.querySelector('.thumb canvas')
      const cell = t?.closest('.thumb')
      if (!t || !cell) return ['thumbnails: none drawn']
      const extra = cell.getBoundingClientRect().height - t.getBoundingClientRect().height
      return extra > 48 ? [`thumbnails: each cell is ${Math.round(extra)} px taller than its picture`] : []
    })
  }],
  /*
   * Kenneth, 2026-11-26: thumbnails were "really muddy". Each one must be
   * rendered at least as many pixels wide as it is shown (times the screen
   * density), and Ctrl+wheel must make them bigger.
   */
  ['thumbnail-size', async (page) => {
    const problems = []
    const strip = page.locator('.thumbs')
    if ((await strip.count()) === 0) { await button(page, 'Thumbnails').click(); await page.waitForTimeout(2500) }
    const sharp = () => page.evaluate(() => {
      const c = document.querySelector('.thumb canvas')
      if (!c) return null
      return { shown: c.getBoundingClientRect().width * devicePixelRatio, drawn: c.width }
    })
    const before = await sharp()
    if (before !== null && before.drawn + 1 < before.shown) problems.push(`thumbnails: drawn ${before.drawn} px wide, shown ${Math.round(before.shown)}`)
    const box = await strip.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + 60)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -100)
    await page.mouse.wheel(0, -100)
    await page.keyboard.up('Control')
    await page.waitForTimeout(2000)
    const after = await sharp()
    if (before !== null && after !== null && after.shown <= before.shown) problems.push('thumbnails: Ctrl+wheel did not make them bigger')
    if (after !== null && after.drawn + 1 < after.shown) problems.push(`thumbnails: drawn ${after.drawn} px wide, shown ${Math.round(after.shown)} after Ctrl+wheel`)
    // Back to three columns for the steps after.
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 100)
    await page.mouse.wheel(0, 100)
    await page.keyboard.up('Control')
    return problems
  }],
  ['search', async (page) => {
    await button(page, 'Search').click()
    await page.keyboard.type('CEILING')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(2500)
    const note = await page.getByText('Limited search').count()
    return note > 0 ? ['search: Light shows the database\'s "Limited search" note'] : []
  }],
  ['every-menu', async (page) => {
    await button(page, 'Contents').click()
    const problems = []
    // Every menu button on screen: opens with something in it, and Escape closes it.
    const count = await page.locator('button[aria-haspopup]').count()
    for (let i = 0; i < count; i++) {
      const b = page.locator('button[aria-haspopup]').nth(i)
      if (!(await b.isVisible()) || !(await b.isEnabled())) continue
      const label = (await b.getAttribute('aria-label')) ?? (await b.innerText()).trim()
      try { await b.click({ timeout: 3000 }) } catch { problems.push(`${label}: shown but cannot be clicked (something covers it)`); continue }
      await page.waitForTimeout(250)
      for (const p of await inspect(page)) problems.push(`${label}: ${p}`)
      await page.screenshot({ path: join(out, `${shotPrefix}every-menu-${String(i).padStart(2, '0')}.png`) })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
      if ((await b.getAttribute('aria-expanded')) === 'true') {
        problems.push(`${label}: Escape did not close its menu`)
        await b.click({ force: true }).catch(() => {})
      }
    }
    return problems
  }],
  ['palette', async (page) => {
    await page.locator('.viewport').click({ position: { x: 200, y: 200 } })
    await page.keyboard.press('Control+k')
    await page.waitForTimeout(300)
    const problems = await inspect(page)
    const rows = await page.locator('.palette-panel [role="option"]').count()
    if (rows < 6) problems.push(`palette: opens with only ${rows} row(s)`)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    if (await page.locator('.palette-panel').count() > 0) problems.push('Escape left the palette open')
    return problems
  }],
  ['hide-markups', async (page) => {
    await page.locator('.viewport').click({ position: { x: 200, y: 200 } })
    await page.keyboard.press('Control+k')
    await page.waitForTimeout(300)
    await page.keyboard.type('Hide all markups')
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(800)
    const problems = await inspect(page)
    const shown = await page.getByRole('button', { name: 'Show markups' }).count()
    if (shown === 0) problems.push('hide-markups: no "Show markups" button says markups are hidden')
    else {
      await page.screenshot({ path: join(out, `${shotPrefix}hide-markups-bar.png`) })
      await page.getByRole('button', { name: 'Show markups' }).first().click()
      await page.waitForTimeout(300)
      if (await page.getByRole('button', { name: 'Show markups' }).count() > 0) problems.push('hide-markups: "Show markups" did not bring them back')
    }
    return problems
  }],
  /*
   * Drawing colours (0.3.139): picked from the zoom menu, they filter the
   * sheet's raster and the thumbnails and nothing else, and Normal takes the
   * filter off again.
   */
  ['drawing-colours', async (page) => {
    const problems = []
    // The zoom menu where the dock has room for it, else the More menu.
    const pick = async (name) => {
      const zoom = page.locator('.dockzoom').filter({ visible: true })
      if (await zoom.count() > 0) {
        await zoom.first().click()
        await page.waitForTimeout(250)
        await page.getByRole('menuitemradio', { name, exact: true }).click()
      } else {
        // Narrow: the zoom menu folds into the sheet pill's "More" menu.
        await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).last().click()
        await page.waitForTimeout(250)
        await page.getByRole('menuitemradio', { name, exact: true }).click()
      }
      await page.waitForTimeout(500)
    }
    const filters = () => page.evaluate(() => ({
      raster: getComputedStyle(document.querySelector('.wshost[data-showing="true"] .stage canvas.rb-raster') ?? document.querySelector('.stage canvas.rb-raster')).filter,
      overlay: getComputedStyle(document.querySelectorAll('.stage canvas')[1]).filter,
      thumb: (() => { const t = document.querySelector('.thumb canvas'); return t === null ? null : getComputedStyle(t).filter })(),
    }))
    await pick('Dark')
    const on = await filters()
    if (!String(on.raster).includes('rb-drawing-dark')) problems.push(`drawing-colours: Dark did not filter the sheet (${on.raster})`)
    if (on.overlay !== 'none') problems.push('drawing-colours: the markup overlay was filtered too; markups must keep their scope colours')
    if (on.thumb !== null && !String(on.thumb).includes('rb-drawing-dark')) problems.push('drawing-colours: the thumbnails did not follow')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}drawing-colours-dark.png`) })
    await pick('Normal')
    const off = await filters()
    if (off.raster !== 'none') problems.push(`drawing-colours: Normal left a filter on the sheet (${off.raster})`)
    return problems
  }],
  ['settings', async (page) => {
    await button(page, 'Settings').last().click()
    await page.waitForTimeout(400)
    const problems = await inspect(page)
    await page.mouse.move(640, 500)
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(60) }
    await page.waitForTimeout(300)
    const top = await page.evaluate(() => document.querySelector('.prefs-layer')?.scrollTop ?? 0)
    if (top === 0) problems.push('settings: the wheel does not scroll the page')
    await page.screenshot({ path: join(out, `${shotPrefix}settings-scrolled.png`) })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
    if (await page.locator('.prefs-layer').count() > 0) problems.push('Escape left Settings open')
    return problems
  }],
  ['privacy-setting', async (page) => {
    // Settings › General › Privacy: the switch for anonymous signals (src/signals).
    await button(page, 'Settings').last().click()
    await page.waitForTimeout(400)
    const problems = []
    const sw = page.getByRole('switch', { name: 'Send anonymous error and usage signals' })
    if (await sw.count() === 0) {
      problems.push('privacy-setting: no switch for anonymous signals in Settings')
    } else {
      await sw.scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      problems.push(...await inspect(page))
      if (await sw.getAttribute('aria-checked') !== 'true') problems.push('privacy-setting: signals should be on by default')
      await sw.click()
      await page.waitForTimeout(200)
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('redbeam.settings.v1') ?? '{}')['general.shareSignals'])
      if (stored !== false) problems.push(`privacy-setting: turning it off stored ${String(stored)}`)
      await page.screenshot({ path: join(out, `${shotPrefix}privacy-setting-off.png`) })
      await sw.click()
      await page.waitForTimeout(200)
      await page.screenshot({ path: join(out, `${shotPrefix}privacy-setting-on.png`) })
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
    return problems
  }],
  ['suggest-skill', async (page) => {
    // Settings › About › Suggest a skill improvement: the report card in its skill mode.
    await button(page, 'Settings').last().click()
    await page.waitForTimeout(400)
    const problems = []
    const entry = page.getByRole('button', { name: /Suggest a skill improvement/ })
    if (await entry.count() === 0) {
      problems.push('suggest-skill: no "Suggest a skill improvement" in Settings › About')
    } else {
      await entry.first().scrollIntoViewIfNeeded()
      await entry.first().click()
      await page.waitForTimeout(300)
      if (await page.getByRole('dialog', { name: 'Suggest a skill improvement' }).count() === 0) {
        problems.push('suggest-skill: the card did not open')
      } else {
        if (await page.getByRole('radio', { name: 'Intake' }).count() === 0) problems.push('suggest-skill: no skill choice')
        problems.push(...await inspect(page))
        await page.screenshot({ path: join(out, `${shotPrefix}suggest-skill.png`) })
        await page.keyboard.press('Escape')
        await page.waitForTimeout(250)
        if (await page.locator('.rpt-card').count() > 0) problems.push('suggest-skill: Escape left the card open')
      }
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
    return problems
  }],
  ['export', async (page) => {
    await button(page, 'Export…').click()
    await page.waitForTimeout(300)
    const problems = await inspect(page)
    await button(page, 'Close').last().click()
    return problems
  }],
  ['add-scope', async (page) => {
    await button(page, 'Add scope').first().click()
    await page.keyboard.type('C-MT-01')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(800)
  }],
  ['takeoff', async (page) => {
    // The dock's Take off opens the scopes; picking one arms the tool it is measured with.
    await page.locator('.dock .docktakeoff').filter({ visible: true }).first().click()
    await page.waitForTimeout(250)
    await page.getByRole('option', { name: /C-MT-01/ }).first().click()
    await page.waitForTimeout(300)
    const box = await page.locator('.viewport').boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    for (const [dx, dy] of [[-120, -80], [120, -80], [120, 80], [-120, 80]]) {
      await page.mouse.click(x + dx, y + dy)
      await page.waitForTimeout(120)
    }
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1200)
  }],
  /*
   * The area just drawn has to stay on screen at every zoom up to 6400%.
   * Markups vanished "past a certain zoom point" (Aaron, 2026-11-25): the
   * overlay culled a polygon by its centroid, so an area bigger than the
   * window disappeared once you zoomed in near its edge. This zooms into the
   * area's corner one Ctrl+wheel notch at a time and reads the markup layer
   * under the cursor after each one.
   */
  ['deep-zoom', async (page) => {
    const problems = []
    await page.keyboard.press('Escape')
    const box = await page.locator('.viewport').boundingBox()
    // 12 px inside the top-left corner of the area the takeoff step drew.
    const x = box.x + box.width / 2 - 108
    const y = box.y + box.height / 2 - 68
    const inked = () => page.evaluate(([cx, cy]) => {
      const c = document.querySelectorAll('.viewport canvas')[1]
      if (!c) return -1
      const r = c.getBoundingClientRect()
      const sx = c.width / r.width, sy = c.height / r.height
      const d = c.getContext('2d').getImageData(Math.round((cx - r.left) * sx) - 2, Math.round((cy - r.top) * sy) - 2, 5, 5).data
      let a = 0
      for (let i = 3; i < d.length; i += 4) a = Math.max(a, d[i])
      return a
    }, [x, y])
    await page.mouse.move(x, y)
    await page.waitForTimeout(200)
    if (await inked() <= 0) problems.push('deep-zoom: no markup under the cursor before zooming (the takeoff step drew nothing?)')
    else {
      await page.keyboard.down('Control')
      for (let i = 0; i < 12; i++) {
        await page.mouse.wheel(0, -120)
        await page.waitForTimeout(150)
        const a = await inked()
        if (a <= 0) {
          problems.push(`deep-zoom: the area vanished after ${i + 1} zoom-in notch(es)`)
          break
        }
      }
      await page.keyboard.up('Control')
      await page.screenshot({ path: join(out, `${shotPrefix}deep-zoom.png`) })
    }
    await page.keyboard.press('Control+0')
    await page.waitForTimeout(400)
    return problems
  }],
  /*
   * Kenneth, 2026-11-26: Count and Length are products. A Count drawn in an
   * area scope offers a count scope rather than leaving the totals.
   */
  ['count-in-area', async (page) => {
    await page.keyboard.press('Escape')
    // The dock offers an area scope only Area and Cutout; C still arms Count, and the scope says it will not count.
    await page.keyboard.press('c')
    await page.waitForTimeout(400)
    const offer = page.getByRole('button', { name: 'New count scope' })
    return (await offer.count()) === 0 ? ['count in an area scope: no "New count scope" offered'] : []
  }],
  ['count-product', async (page) => {
    await page.getByRole('button', { name: 'New count scope' }).first().click()
    await page.waitForTimeout(800)
    const product = page.locator('#scope-type')
    if ((await product.count()) === 0) { await page.getByRole('button', { name: /^Setup/ }).first().click(); await page.waitForTimeout(400) }
    if ((await product.count()) === 0) return ['count scope: its Setup did not open']
    const value = await product.inputValue()
    await page.keyboard.press('Escape')
    return value === 'measure:count' ? [] : [`count scope: Product shows ${value}, not Count`]
  }],
  ['takeoff-menus', async (page) => {
    const problems = []
    const count = await page.locator('button[aria-haspopup]').count()
    for (let i = 0; i < count; i++) {
      const b = page.locator('button[aria-haspopup]').nth(i)
      if (!(await b.isVisible()) || !(await b.isEnabled())) continue
      const label = (await b.getAttribute('aria-label')) ?? (await b.innerText()).trim()
      try { await b.click({ timeout: 3000 }) } catch { problems.push(`${label}: shown but cannot be clicked (something covers it)`); continue }
      await page.waitForTimeout(250)
      for (const p of await inspect(page)) problems.push(`${label}: ${p}`)
      await page.screenshot({ path: join(out, `${shotPrefix}takeoff-menu-${String(i).padStart(2, '0')}.png`) })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
      if ((await b.getAttribute('aria-expanded')) === 'true') {
        problems.push(`${label}: Escape did not close its menu`)
        await b.click({ force: true }).catch(() => {})
      }
    }
    return problems
  }],
  /*
   * The X with a save that does not answer: it used to do nothing, with
   * nothing on screen (0.3.63). Now it asks within seconds, and once the save
   * lands the window goes, by destroy rather than another close request.
   */
  ['custom-pattern', async (page) => {
    /*
     * Custom patterns (beta, 0.3.84): an agent designs a product as a recipe
     * and saves it as a draft; the person sees it laid out on the sheet and
     * its layers, draft state and approve buttons in the scope's Setup.
     */
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    const off = await act('save_pattern', { recipe: { name: 'x', layers: [] } })
    if (off.setting !== 'beta.customPatterns') problems.push(`custom-pattern: with the beta off, save_pattern should name the setting, said ${JSON.stringify(off).slice(0, 140)}`)
    await act('set_setting', { setting: 'beta.customPatterns', value: true })
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const scope = await act('create_scope', { label: 'CL-TRI', productType: 'custom_pattern' })
    if (typeof scope.scopeId !== 'string') return [`custom-pattern: could not add a pattern scope: ${JSON.stringify(scope).slice(0, 160)}`]
    await act('create_markup', { kind: 'area', scopeId: scope.scopeId, rings: [[{ x: 0.3, y: 0.3 }, { x: 0.62, y: 0.3 }, { x: 0.62, y: 0.6 }, { x: 0.3, y: 0.6 }]] })
    const fmt = await act('describe_product', { productType: 'custom_pattern' })
    const tri = fmt.format?.examples?.triangles
    if (tri === undefined) problems.push(`custom-pattern: describe_product gives no triangle example: ${JSON.stringify(fmt).slice(0, 160)}`)
    const saved = await act('save_pattern', { scopeId: scope.scopeId, recipe: tri ?? {} })
    if (saved.saved !== true) problems.push(`custom-pattern: save_pattern did not save: ${JSON.stringify(saved).slice(0, 200)}`)
    await act('set_scope_direction', { scopeId: scope.scopeId, x1: 0.3, y1: 0.3, x2: 0.62, y2: 0.3 })
    await act('set_active_scope', { scopeId: scope.scopeId })
    await page.waitForTimeout(1200)
    await page.screenshot({ path: join(out, `${shotPrefix}custom-pattern-sheet.png`) })
    const listed = await act('list_scopes', {})
    const mine = listed.scopes?.find((x) => x.scopeId === scope.scopeId)
    if (mine?.productLabel !== tri?.name) problems.push(`custom-pattern: list_scopes should name the scope's product by its pattern, says ${mine?.productLabel}`)
    // Back to the list of scopes, if a scope is open, then into this one.
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    const root = page.locator('nav.crumbs button').first()
    if (await root.count() > 0) await root.click()
    await page.waitForTimeout(300)
    await page.locator('.es-row', { hasText: 'CL-TRI' }).first().click()
    await page.waitForTimeout(500)
    const setup = page.getByRole('button', { name: /^Setup/ }).first()
    if (await setup.getAttribute('aria-expanded') !== 'true') await setup.click()
    await page.waitForTimeout(500)
    if (await page.locator('.pt-card').count() === 0) problems.push('custom-pattern: the scope\'s Setup shows no pattern card')
    await page.evaluate(() => document.querySelector('.pt-card')?.scrollIntoView({ block: 'end' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}custom-pattern-setup.png`) })
    await page.locator('.pt-wrap').first().screenshot({ path: join(out, `${shotPrefix}custom-pattern-card.png`) })
    // The person approves it: its lines are verified from then on.
    await page.getByRole('button', { name: 'Approve, add to library' }).click()
    await page.waitForTimeout(900)
    const listedNow = await act('list_patterns', {})
    if (listedNow.library?.length !== 1) problems.push(`custom-pattern: approving into the library should list one pattern, lists ${JSON.stringify(listedNow.library).slice(0, 120)}`)
    const bom = await act('get_bom', {})
    const unverified = (bom.lines ?? []).filter((l) => l.scopeId === scope.scopeId && l.confidence !== 'verified')
    if (unverified.length > 0) problems.push(`custom-pattern: an approved pattern's lines should be verified: ${JSON.stringify(unverified).slice(0, 400)}`)
    await page.evaluate(() => document.querySelector('.pt-card')?.scrollIntoView({ block: 'end' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}custom-pattern-approved.png`) })
    await page.locator('.pt-wrap').first().screenshot({ path: join(out, `${shotPrefix}custom-pattern-card-approved.png`) })
    // The agent adds rails: only the new layer waits for the person.
    const withRails = { ...tri, layers: [...tri.layers.filter((l) => l.kind !== 'hardware'), { id: 'rails', kind: 'lines', name: 'Rails', run: 'across', spacing: "4'", stock: "16'" }, ...tri.layers.filter((l) => l.kind === 'hardware')] }
    const again = await act('save_pattern', { scopeId: scope.scopeId, recipe: withRails })
    if (JSON.stringify(again.draftLayers) !== JSON.stringify(['rails'])) problems.push(`custom-pattern: adding a layer to an approved pattern should leave only it a draft, drafts ${JSON.stringify(again.draftLayers ?? again).slice(0, 160)}`)
    await page.waitForTimeout(700)
    await page.evaluate(() => document.querySelector('.pt-wrap')?.scrollIntoView({ block: 'end' }))
    await page.screenshot({ path: join(out, `${shotPrefix}custom-pattern-new-layer.png`) })
    await page.locator('.pt-wrap').first().screenshot({ path: join(out, `${shotPrefix}custom-pattern-card-new-layer.png`) })
    // Leave the next step the scope that was open, as it found it.
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  ['stored-primitive', async (page) => {
    /*
     * Stored primitives (2026-11-27): an agent saves Parallel Open Cell as a
     * draft, lays one scope over four islands with island 4's own cross
     * positions, and the summary is the 700 Bay cut list. The person
     * approves it once, in Setup, and the library then lists it approved.
     */
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('set_setting', { setting: 'beta.customPatterns', value: true })
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const about = await act('describe_primitive', {})
    const saved = await act('save_primitive', { definition: about.example })
    if (saved.status !== 'draft') return [`stored-primitive: save_primitive did not save a draft: ${JSON.stringify(saved).slice(0, 200)}`]
    const bad = await act('save_primitive', { definition: { ...about.example, parameters: { maxPeice: 120 } } })
    if (!/parameters\.maxPeice/.test(String(bad.error))) problems.push(`stored-primitive: a misspelt parameter should be named in the error, said ${JSON.stringify(bad).slice(0, 200)}`)
    const scope = await act('create_scope', {
      label: 'SC-1', primitive: saved.primitiveId,
      parameters: { mainPositions: [8.875, 42.75, 103.25, 135.125], crossPositions: [8.875, 40.75, 108, 175.25, 207.125] },
    })
    if (typeof scope.scopeId !== 'string') return [`stored-primitive: create_scope with a primitive failed: ${JSON.stringify(scope).slice(0, 200)}`]
    // Four islands drawn roughly; their exact outside sizes are stated per area.
    const box = (x, y, w, h) => [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]]
    const ids = []
    // At 1/8" = 1'-0" on this sheet: 18' is 0.1324 of its width, 12' is 0.1364 of its height.
    for (const [x, y, w] of [[0.12, 0.2, 0.1324], [0.4, 0.2, 0.1324], [0.12, 0.5, 0.1324], [0.4, 0.5, 0.1103]]) {
      const m = await act('create_markup', { kind: 'area', scopeId: scope.scopeId, rings: box(x, y, w, 0.1364) })
      ids.push(m.id ?? m.markupId)
    }
    const size = (l) => ({ length: l, width: 144 })
    const upd = await act('update_scope', {
      scopeId: scope.scopeId,
      areaParameters: {
        [ids[0]]: size(216), [ids[1]]: size(216), [ids[2]]: size(216),
        [ids[3]]: { ...size(180), crossPositions: [8.875, 40.75, 90, 139.25, 171.125] },
      },
    })
    if (upd.error !== undefined) problems.push(`stored-primitive: areaParameters refused: ${JSON.stringify(upd).slice(0, 300)}`)
    await page.waitForTimeout(900)
    const bom = await act('get_bom', { scopeId: scope.scopeId })
    const skus = Object.fromEntries((bom.lines ?? []).filter((l) => l.lengthInches !== undefined).map((l) => [l.label, l.quantity]))
    const want = { "Frame main 9'-0 mitre 1 end": 12, "Frame main 7'-6 mitre 1 end": 4, "Frame end 6'-0 mitre 1 end": 16, "Main 8'-10": 24, "Main 7'-4": 8, 'Cross 58-1/2in': 20, 'Cross 31-7/8in': 20, 'Cross 29-7/8in': 20, 'Cross 5-7/8in': 40 }
    if (JSON.stringify(skus) !== JSON.stringify(want)) problems.push(`stored-primitive: the cut list is not 700 Bay's: ${JSON.stringify(skus)}`)
    if ((bom.lines ?? []).some((l) => /, whole$/.test(l.label))) problems.push('stored-primitive: the BOM repeats SKUs as ", whole" lines')
    await act('set_active_scope', { scopeId: scope.scopeId })
    await page.waitForTimeout(900)
    await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-sheet.png`) })
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    const root = page.locator('nav.crumbs button').first()
    if (await root.count() > 0) await root.click()
    await page.waitForTimeout(300)
    await page.locator('.es-row', { hasText: 'SC-1' }).first().click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-parts.png`) })
    const setup = page.getByRole('button', { name: /^Setup/ }).first()
    if (await setup.getAttribute('aria-expanded') !== 'true') await setup.click()
    await page.waitForTimeout(500)
    if (await page.locator('.pm-params').count() === 0) problems.push('stored-primitive: the scope\'s Setup shows no primitive card')
    for (const p of await inspect(page)) problems.push(`stored-primitive: ${p}`)
    await page.evaluate(() => document.querySelector('.pt-wrap')?.scrollIntoView({ block: 'end' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-setup.png`) })
    await page.locator('.pt-wrap').first().screenshot({ path: join(out, `${shotPrefix}stored-primitive-card.png`) })
    // The viewer: one island drawn with its seams and hangers, the rules, sizes and variables.
    const hung = await act('update_scope', { scopeId: scope.scopeId, parameters: { hangerSpacing: 48, hangerFromEnd: 6 } })
    if (hung.error !== undefined) problems.push(`stored-primitive: hangerSpacing refused: ${hung.error}`)
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'View primitive' }).click()
    await page.waitForTimeout(500)
    const viewer = page.getByRole('dialog', { name: /Parallel Open Cell/ })
    if (await viewer.count() === 0) problems.push('stored-primitive: View primitive opened no viewer')
    else {
      if (await viewer.locator('.pv-svg rect').count() < 40) problems.push('stored-primitive: the viewer drew too few pieces')
      if (await viewer.locator('.pv-hanger').count() === 0) problems.push('stored-primitive: the viewer drew no hangers at 48" spacing')
      for (const t of ['Design basis', 'Components', 'Suspension', 'Variables']) {
        if (await viewer.getByRole('heading', { name: t }).count() === 0) problems.push(`stored-primitive: the viewer has no ${t} section`)
      }
      for (const p of await inspect(page)) problems.push(`stored-primitive viewer: ${p}`)
      await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-viewer.png`) })
      await viewer.locator('.pv-right').evaluate((el) => { el.scrollTop = el.scrollHeight * 0.42 })
      await page.waitForTimeout(200)
      await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-viewer-variables.png`) })
      await viewer.locator('.pv-right').evaluate((el) => { el.scrollTop = 0 })
      // Island 4, its own cross spacing.
      const options = await viewer.locator('#pv-area option').count()
      if (options !== 4) problems.push(`stored-primitive: the viewer should offer 4 islands, offers ${options}`)
      else {
        await viewer.locator('#pv-area').selectOption({ index: 3 })
        await page.waitForTimeout(300)
        await page.screenshot({ path: join(out, `${shotPrefix}stored-primitive-viewer-island4.png`) })
      }
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
      if (await page.getByRole('dialog', { name: /Parallel Open Cell/ }).count() > 0) problems.push('stored-primitive: Escape did not close the viewer')
    }
    await act('update_scope', { scopeId: scope.scopeId, parameters: { hangerSpacing: null, hangerFromEnd: null } })
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Approve primitive' }).click()
    await page.waitForTimeout(900)
    const listed = await act('list_primitives', {})
    const entry = (listed.library ?? []).find((e) => e.primitiveId === saved.primitiveId)
    if (entry?.status !== 'approved') problems.push(`stored-primitive: after Approve the library should list it approved: ${JSON.stringify(listed.library).slice(0, 200)}`)
    const after = await act('get_bom', { scopeId: scope.scopeId })
    if ((after.lines ?? []).some((l) => l.confidence !== 'verified')) problems.push('stored-primitive: an approved primitive\'s lines should be verified')
    await page.locator('.pt-wrap').first().screenshot({ path: join(out, `${shotPrefix}stored-primitive-card-approved.png`) })
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  ['primitive-gallery', async (page) => {
    /*
     * More than one system (Aaron, 2026-11-28): baffles, planks on carriers
     * and a lay-in tee grid, each saved from its generator's example, laid
     * over one room and opened in the viewer, so the viewer is shown to work
     * for any primitive, not only Parallel Open Cell.
     */
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('set_setting', { setting: 'beta.customPatterns', value: true })
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    const systems = [
      { generator: 'linear_baffle', label: 'BAF-1', size: { length: 240, width: 120 }, at: [0.6, 0.2], name: /Linear baffle/, sku: /^Baffle /, rects: 15 },
      { generator: 'plank_slat', label: 'PLK-1', size: { length: 240, width: 100 }, at: [0.6, 0.45], name: /Linear plank/, sku: /^Plank /, rects: 40 },
      { generator: 'panel_grid', label: 'ACT-1', size: { length: 220, width: 170 }, at: [0.6, 0.7], name: /Lay-in/, sku: /^Panel 24 × 48in$/, rects: 60 },
    ]
    for (const sys of systems) {
      const about = await act('describe_primitive', { generator: sys.generator })
      if (about.example === undefined) { problems.push(`primitive-gallery: describe_primitive has no example for ${sys.generator}`); continue }
      const saved = await act('save_primitive', { definition: about.example })
      if (saved.status !== 'draft') { problems.push(`primitive-gallery: ${sys.generator} did not save: ${JSON.stringify(saved).slice(0, 200)}`); continue }
      const scope = await act('create_scope', { label: sys.label, primitive: saved.primitiveId, parameters: { hangerSpacing: 48 } })
      if (typeof scope.scopeId !== 'string') { problems.push(`primitive-gallery: ${sys.label} scope failed: ${JSON.stringify(scope).slice(0, 200)}`); continue }
      const [x, y] = sys.at
      const w = sys.size.length / 12 * 0.007356, h = sys.size.width / 12 * 0.011367
      const m = await act('create_markup', { kind: 'area', scopeId: scope.scopeId, rings: [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]] })
      await act('update_scope', { scopeId: scope.scopeId, areaParameters: { [m.id ?? m.markupId]: sys.size } })
      await page.waitForTimeout(800)
      const bom = await act('get_bom', { scopeId: scope.scopeId })
      if (!(bom.lines ?? []).some((l) => sys.sku.test(l.label))) problems.push(`primitive-gallery: ${sys.label} BOM has no ${sys.sku} line: ${JSON.stringify((bom.lines ?? []).map((l) => l.label)).slice(0, 300)}`)
      const root = page.locator('nav.crumbs button').first()
      if (await root.count() > 0) await root.click()
      await page.waitForTimeout(300)
      await page.locator('.es-row', { hasText: sys.label }).first().click()
      await page.waitForTimeout(500)
      const setup = page.getByRole('button', { name: /^Setup/ }).first()
      if (await setup.getAttribute('aria-expanded') !== 'true') await setup.click()
      await page.waitForTimeout(400)
      await page.getByRole('button', { name: 'View primitive' }).click()
      await page.waitForTimeout(500)
      const viewer = page.getByRole('dialog', { name: sys.name })
      if (await viewer.count() === 0) { problems.push(`primitive-gallery: ${sys.label} opened no viewer`); continue }
      if (await viewer.locator('.pv-svg rect').count() < sys.rects) problems.push(`primitive-gallery: ${sys.label} drew ${await viewer.locator('.pv-svg rect').count()} pieces`)
      if (await viewer.locator('.pv-hanger').count() === 0) problems.push(`primitive-gallery: ${sys.label} drew no hangers`)
      if (await viewer.locator('.pv-errors').count() > 0) problems.push(`primitive-gallery: ${sys.label} viewer shows errors: ${await viewer.locator('.pv-errors').textContent()}`)
      if (await viewer.locator('.pv-kv dt').count() < 6) problems.push(`primitive-gallery: ${sys.label} viewer lists too few component facts`)
      for (const p of await inspect(page)) problems.push(`primitive-gallery ${sys.label}: ${p}`)
      await page.screenshot({ path: join(out, `${shotPrefix}primitive-gallery-${sys.generator}.png`) })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  /*
   * Clicking a markup in a scope's list, zoomed far in, has to land ON the
   * markup. It used to show the sheet's top-left corner at that zoom (Aaron,
   * 2026-11-26): a new sheet's offsets were reset to 0,0 and nothing framed
   * the markup, and on the sheet already showing nothing moved at all.
   */
  ['markup-jump', async (page) => {
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    const scope = await act('create_scope', { label: 'JUMP-01', scopeType: 'area' })
    if (typeof scope.scopeId !== 'string') return [`markup-jump: could not add a scope: ${JSON.stringify(scope).slice(0, 160)}`]
    const box = (x, y) => [[{ x, y }, { x: x + 0.03, y }, { x: x + 0.03, y: y + 0.02 }, { x, y: y + 0.02 }]]
    await act('create_markup', { kind: 'area', scopeId: scope.scopeId, rings: box(0.7, 0.75) })
    await act('create_markup', { kind: 'area', scopeId: scope.scopeId, page: 3, rings: box(0.55, 0.6) })
    await page.waitForTimeout(600)
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    await page.locator('.es-row', { hasText: 'JUMP-01' }).first().click()
    await page.waitForTimeout(500)
    const rows = page.locator('button.es-mk')
    if (await rows.count() < 2) return [`markup-jump: the scope lists ${await rows.count()} markup(s), expected 2`]
    // Where the stage's centre is on the sheet, normalized, and the zoom.
    const centre = () => page.evaluate(() => {
      const rb = window.__redbeam
      const v = rb.view(), w = rb.page.width, h = rb.page.height
      return { page: rb.pageIndex ?? null, zoom: v.zoom, x: (v.ox + v.vw / 2) / (v.zoom * w), y: (v.oy + v.vh / 2) / (v.zoom * h) }
    })
    const zoomIn = async (notches) => {
      const vp = await page.locator('.viewport').boundingBox()
      await page.mouse.move(vp.x + 40, vp.y + 40)
      await page.keyboard.down('Control')
      for (let i = 0; i < notches; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60) }
      await page.keyboard.up('Control')
      await page.waitForTimeout(300)
    }
    const expectOn = async (label, cx, cy, zoomBefore) => {
      const c = await centre()
      if (Math.abs(c.x - cx) > 0.01 || Math.abs(c.y - cy) > 0.01) problems.push(`markup-jump: ${label}: the view is centred on ${c.x.toFixed(3)},${c.y.toFixed(3)} of the sheet, not on the markup at ${cx},${cy}`)
      if (zoomBefore !== undefined && Math.abs(c.zoom - zoomBefore) > 1e-6) problems.push(`markup-jump: ${label}: zoom changed from ${zoomBefore} to ${c.zoom} though the markup fits`)
    }
    // Another sheet, zoomed far in (the markup still fits).
    await zoomIn(3)
    let z = (await centre()).zoom
    await rows.nth(1).click()
    await page.waitForTimeout(1200)
    await expectOn('another sheet', 0.565, 0.61, z)
    await page.screenshot({ path: join(out, `${shotPrefix}markup-jump-other-sheet.png`) })
    // Back to the first sheet's markup, still zoomed in.
    z = (await centre()).zoom
    await rows.nth(0).click()
    await page.waitForTimeout(1200)
    await expectOn('back to the first sheet', 0.715, 0.76, z)
    // The sheet already showing: pan away, then click its markup again.
    await page.keyboard.press('Control+0')
    await page.waitForTimeout(300)
    await zoomIn(3)
    z = (await centre()).zoom
    await rows.nth(0).click()
    await page.waitForTimeout(600)
    await expectOn('the sheet already showing', 0.715, 0.76, z)
    await page.screenshot({ path: join(out, `${shotPrefix}markup-jump-same-sheet.png`) })
    // All the way in, where the markup no longer fits: zoom out just enough.
    await page.keyboard.press('Control+0')
    await page.waitForTimeout(300)
    await zoomIn(30)
    await rows.nth(1).click()
    await page.waitForTimeout(1200)
    await expectOn('all the way in', 0.565, 0.61)
    const c = await centre()
    if (!(c.zoom < 64)) problems.push(`markup-jump: all the way in: the zoom stayed at ${c.zoom}, too close to show the whole markup`)
    await page.screenshot({ path: join(out, `${shotPrefix}markup-jump-all-the-way-in.png`) })
    await page.keyboard.press('Control+0')
    await page.waitForTimeout(300)
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  /*
   * A scope's own layout settings (Aaron, 2026-11-27): where its areas start
   * and what its preview draws, in Setup, one scope at a time.
   */
  ['scope-layout', async (page) => {
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const mk = async (label) => {
      const sc = await act('create_scope', { label, productType: 'panels', specifications: { panelWidth: '2', panelWidthUnit: 'ft', panelLength: '4', panelLengthUnit: 'ft' } })
      return sc.scopeId
    }
    const a = await mk('LAY-A'), b = await mk('LAY-B')
    if (typeof a !== 'string' || typeof b !== 'string') return ['scope-layout: could not add scopes']
    await act('create_markup', { kind: 'area', scopeId: a, rings: [[{ x: 0.3, y: 0.3 }, { x: 0.5, y: 0.3 }, { x: 0.5, y: 0.5 }, { x: 0.3, y: 0.5 }]] })
    await act('set_scope_direction', { scopeId: a, x1: 0.3, y1: 0.3, x2: 0.5, y2: 0.3 })
    await act('update_scope', { scopeId: a, specifications: { layoutPatternStart: 'automatic', layoutPerArea: 'true', layoutShowSeams: 'false' } })
    const pa = await act('get_pattern', { scopeId: a }), pb = await act('get_pattern', { scopeId: b })
    if (pa.layoutSettings?.patternStart !== 'automatic' || pa.layoutSettings?.showSeams !== false) problems.push(`scope-layout: LAY-A did not keep its own settings: ${JSON.stringify(pa.layoutSettings).slice(0, 200)}`)
    if (pb.layoutSettings?.patternStart !== 'top-left' || pb.layoutSettings?.showSeams !== true) problems.push(`scope-layout: LAY-B took LAY-A's settings: ${JSON.stringify(pb.layoutSettings).slice(0, 200)}`)
    await act('set_active_scope', { scopeId: a })
    await page.waitForTimeout(800)
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    await page.locator('button.es-row', { hasText: 'LAY-A' }).first().click()
    await page.waitForTimeout(800)
    const setup = page.getByRole('button', { name: /^Setup/ }).first()
    if (await setup.count() > 0 && await page.locator('#scope-pattern-start').count() === 0) await setup.click()
    await page.waitForTimeout(500)
    for (const id of ['#scope-pattern-start', '#scope-per-area', '#scope-layoutShowOverflow', '#scope-layoutShowRails', '#scope-layoutShowTrim', '#scope-layoutShowSeams']) {
      if (await page.locator(id).count() === 0) problems.push(`scope-layout: Setup has no ${id}`)
    }
    if (await page.locator('#scope-layoutShowSeams').getAttribute('aria-checked').catch(() => null) !== 'false') problems.push('scope-layout: Seams switch does not show the scope\'s Off')
    for (const p of await inspect(page)) problems.push(`scope-layout: ${p}`)
    await page.locator('#scope-layoutShowSeams').scrollIntoViewIfNeeded().catch(() => {})
    await page.mouse.move(5, 5)
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}scope-layout-setup.png`) })
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  /*
   * A cassette scope's parts (#174-#177): full and built-to-fit cassettes,
   * baffles cut to fit, installed length, and trim in feet.
   */
  ['cassette-parts', async (page) => {
    const problems = []
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const scope = await act('create_scope', {
      label: 'CASS-01', productType: 'baffle_cassette',
      specifications: { spacing: '6', spacingUnit: 'in', stockLength: '8', stockLengthUnit: 'ft', cassetteWidth: '24', cassetteWidthUnit: 'in', cassetteLength: '8', cassetteLengthUnit: 'ft', yieldGranularity: 'half', removableShare: '10', spacingSource: 'section' },
    })
    if (typeof scope.scopeId !== 'string') return [`cassette-parts: could not add a cassette scope: ${JSON.stringify(scope).slice(0, 160)}`]
    await act('create_markup', { kind: 'area', scopeId: scope.scopeId, rings: [[{ x: 0.3, y: 0.3 }, { x: 0.57, y: 0.3 }, { x: 0.57, y: 0.53 }, { x: 0.3, y: 0.53 }]] })
    await act('set_scope_direction', { scopeId: scope.scopeId, x1: 0.3, y1: 0.3, x2: 0.57, y2: 0.3 })
    await act('set_active_scope', { scopeId: scope.scopeId })
    await page.waitForTimeout(1200)
    const bom = await act('get_bom', { scopeId: scope.scopeId })
    const keys = (bom.lines ?? []).map((l) => l.itemKey)
    for (const k of ['cassette_full', 'cassette_partial', 'perimeter_length', 'installed_length']) {
      if (!keys.includes(k)) problems.push(`cassette-parts: get_bom has no ${k} line: ${keys.join(', ')}`)
    }
    const list = await act('get_piece_list', { scopeId: scope.scopeId })
    if (list.cassettes === undefined) problems.push(`cassette-parts: get_piece_list gives no cassettes: ${JSON.stringify(list).slice(0, 160)}`)
    const prior = await page.locator('nav.crumbs .crumb.current').first().textContent().catch(() => null)
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    await page.locator('button.es-row', { hasText: 'CASS-01' }).first().click()
    await page.waitForTimeout(1000)
    await page.screenshot({ path: join(out, `${shotPrefix}cassette-parts-scope.png`) })
    const text = await page.locator('aside.es-panel').first().innerText().catch(() => '')
    if (!/built to fit/.test(text)) problems.push('cassette-parts: the Cassettes line does not say how many are built to fit')
    // Setup: the cassette's own fields, the spacing source, and the width refused at 7 1/2" spacing.
    await act('update_scope', { scopeId: scope.scopeId, specifications: { spacing: '7 1/2', spacingSource: '' } })
    await page.waitForTimeout(800)
    const setup = page.getByRole('button', { name: /^Setup/ }).first()
    if (await setup.count() > 0) await setup.click()
    await page.waitForTimeout(600)
    for (const id of ['#measure-cassette-l', '#measure-gap', '#scope-removable', '#scope-spacing-source']) {
      if (await page.locator(id).count() === 0) problems.push(`cassette-parts: Setup has no ${id}`)
    }
    const setupText = await page.locator('aside.es-panel').first().innerText().catch(() => '')
    if (!/not a whole number of 7 1\/2" spacings\. Use 22 1\/2" or 30"/.test(setupText)) problems.push('cassette-setup: a 24" width at 7 1/2" spacing is not refused')
    for (const p of await inspect(page)) problems.push(`cassette-setup: ${p}`)
    await page.locator('#scope-spacing-source').scrollIntoViewIfNeeded().catch(() => {})
    await page.screenshot({ path: join(out, `${shotPrefix}cassette-setup.png`) })
    if (await page.locator('nav.crumbs button').count() > 0) await page.locator('nav.crumbs button').first().click()
    await page.waitForTimeout(300)
    if (prior !== null) await page.locator('.es-row', { hasText: prior }).first().click()
    await page.waitForTimeout(300)
    return problems
  }],
  /*
   * Line | Arc | Circle in the dock's bar while tracing, the Link
   * tool's picker and the detail-callout review (Kenneth, 2026-11-26, items 8
   * and 12). Each must open, read cleanly in both themes, and close on Escape
   * or Cancel.
   */
  ['segment-bar', async (page) => {
    const problems = []
    await page.keyboard.press('Escape')
    // Its own area scope: an earlier step may leave a count scope active, which arms Count.
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    const scope = await act('create_scope', { label: 'Sweep arcs', scopeType: 'area' })
    if (scope.scopeId !== undefined) await act('set_active_scope', { scopeId: scope.scopeId })
    await page.waitForTimeout(300)
    await page.keyboard.press('a')
    await page.waitForTimeout(200)
    const box = await page.locator('.viewport').boundingBox()
    await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2 - 60)
    await page.keyboard.press('a')
    await page.waitForTimeout(200)
    const bar = page.getByRole('toolbar', { name: 'Segment' })
    if (await bar.count() !== 1) problems.push('segment-bar: no Line / Arc / Circle bar while tracing an area')
    else if (await bar.getByRole('button', { name: /Arc/ }).getAttribute('aria-pressed') !== 'true') problems.push('segment-bar: A did not switch to Arc')
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}segment-bar-arc.png`) })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    return problems
  }],
  ['link-tool', async (page) => {
    const problems = []
    await page.keyboard.press('Escape')
    // Link is in the dock's Markup menu (option D).
    await page.getByRole('button', { name: 'Markup', exact: true }).click()
    await page.waitForTimeout(150)
    await page.getByRole('menuitemradio', { name: /^Link/ }).click()
    await page.waitForTimeout(200)
    if (await page.getByRole('toolbar', { name: 'Link' }).count() !== 1) problems.push('link-tool: no hint bar with the Link tool in hand')
    const box = await page.locator('.viewport').boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x - 60, y - 30)
    await page.mouse.down()
    await page.mouse.move(x + 60, y + 30, { steps: 5 })
    await page.mouse.up()
    const picker = page.getByRole('dialog', { name: 'Link to a sheet' })
    await picker.waitFor({ timeout: 3000 }).catch(() => problems.push('link-tool: dragging a box did not open the sheet picker'))
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}link-picker.png`) })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    if (await picker.count() > 0) problems.push('link-tool: Escape left the sheet picker open')
    return problems
  }],
  ['callout-review', async (page) => {
    const problems = []
    await page.getByRole('button', { name: /Link all detail callouts/ }).click()
    const panel = page.getByRole('complementary', { name: 'Detail callouts' })
    // A set whose sheets have no numbers says so in the status line instead.
    if (await panel.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
      await page.waitForFunction(() => !document.querySelector('.calloutreview progress'), null, { timeout: 30000 }).catch(() => problems.push('callout-review: still reading after 30 s'))
      await page.screenshot({ path: join(out, `${shotPrefix}callout-review.png`) })
      await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.waitForTimeout(200)
      if (await panel.count() > 0) problems.push('callout-review: Cancel left the list open')
    }
    await page.keyboard.press('h')
    return problems
  }],
  ['slow-close', async (page) => {
    const problems = []
    await page.keyboard.press('Escape')
    await page.evaluate(() => { window.__sweepHoldSaves = true })
    // A change to save: the area just drawn, undone.
    await page.locator('.viewport').click({ position: { x: 40, y: 40 } })
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(150)
    await page.locator('.wincontrols .wcbtn.close').click()
    const ask = page.getByRole('dialog', { name: 'Still saving the takeoff into the PDF' })
    try { await ask.waitFor({ timeout: 20000 }) } catch { problems.push('slow-close: the X showed nothing while the save hung') }
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}slow-close-ask.png`) })
    await button(page, 'Keep working').click().catch(() => problems.push('slow-close: no Keep working'))
    await page.waitForTimeout(200)
    if (await ask.count() > 0) problems.push('slow-close: Keep working left the ask up')
    await page.evaluate(() => { window.__sweepHoldSaves = false; for (const go of window.__sweepHeld ?? []) go(); window.__sweepHeld = [] })
    await page.waitForTimeout(500)
    const before = await page.evaluate(() => window.__sweepCalls.length)
    await page.locator('.wincontrols .wcbtn.close').click()
    await page.waitForTimeout(1500)
    const asked = await page.evaluate((n) => window.__sweepCalls.slice(n), before)
    if (!asked.includes('plugin:window|destroy')) problems.push(`slow-close: a second X after the save landed did not close (${asked.filter((c) => c.startsWith('plugin:window')).join(', ') || 'no window call'})`)
    await page.keyboard.press('Control+y')
    await page.waitForTimeout(300)
    return problems
  }],
  ['second-tab', async (page) => {
    await page.keyboard.press('Escape')
    await button(page, 'Open another document').click()
    await page.waitForTimeout(3000)
  }],
  ['tab-menu', async (page) => opensAndEscapes(
    page,
    () => page.locator('[data-tab][role="tab"]').filter({ visible: true }).first().click({ button: 'right' }),
    '.tabctx', 'the tab menu',
  )],
  /*
   * The `+N` overflow (Aaron, 2026-12-07: "I can't click the +3"). Its menu
   * hung absolute inside the strip, which clips, so it opened invisible.
   * Squeeze the window until a tab tucks away, open `+N`, and reach it.
   */
  ['tab-overflow', async (page) => {
    const problems = []
    const size = page.viewportSize()
    await page.keyboard.press('Escape')
    const extra = ['Third set', 'Fourth set', 'Fifth set'].map((n) => `C:\\Jobs\\Sweep\\${n}.pdf`)
    await page.evaluate((f) => { window.__sweepPick = f }, extra)
    await button(page, 'Open another document').filter({ visible: true }).first().click()
    await page.waitForTimeout(4000)
    await page.evaluate(() => { delete window.__sweepPick })
    const names = await page.locator('[data-tab][role="tab"] .tabname').filter({ visible: true }).allTextContents()
    let w = size.width
    while (await page.locator('.tabmore').filter({ visible: true }).count() === 0 && w > 400) {
      w -= 80
      await page.setViewportSize({ width: w, height: size.height })
      await page.waitForTimeout(150)
    }
    if (await page.locator('.tabmore').filter({ visible: true }).count() === 0) {
      problems.push(`tab-overflow: no +N button at ${w}px with ${names.length} tabs`)
    } else {
      const active = async () => page.locator('[data-tab][role="tab"].active .tabname').filter({ visible: true }).first().textContent()
      const before = await active()
      await page.locator('.tabmore').filter({ visible: true }).click()
      await page.waitForTimeout(250)
      const menu = page.getByRole('menu', { name: 'More documents' })
      const row = menu.getByRole('menuitem').first()
      const box = await row.boundingBox()
      if (box === null || box.height < 10) problems.push('tab-overflow: clicking +N shows no list of the hidden PDFs')
      else {
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="menuitem"]') !== null, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
        if (!hit) problems.push('tab-overflow: something covers the hidden PDFs list')
        await page.screenshot({ path: join(out, `${shotPrefix}tab-overflow-open.png`) })
        const picked = (await row.locator('.tabname').textContent()) ?? ''
        await row.click()
        await page.waitForTimeout(800)
        if (await menu.count() > 0) problems.push('tab-overflow: picking a PDF left the list open')
        const now = await active()
        if (now !== picked || now === before) problems.push(`tab-overflow: picking "${picked}" from +N showed "${now}"`)
      }
      if (await page.locator('.tabmore').filter({ visible: true }).count() > 0) {
        await page.locator('.tabmore').filter({ visible: true }).click()
        await page.waitForTimeout(200)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(200)
        if (await page.locator('.tabmenu').filter({ visible: true }).count() > 0) problems.push('tab-overflow: Escape left the +N list open')
      }
    }
    await page.setViewportSize(size)
    await page.waitForTimeout(300)
    // Leave the strip as the steps after this expect it.
    for (const n of ['Third set', 'Fourth set', 'Fifth set']) {
      const close = page.getByRole('button', { name: `Close ${n}`, exact: true }).filter({ visible: true })
      if (await close.count() > 0) { await close.first().click({ force: true }); await page.waitForTimeout(800) }
    }
    return problems
  }],
  ['narrow', async (page) => {
    await page.setViewportSize({ width: 1024, height: 700 })
    await page.waitForTimeout(600)
  }],
  ['narrow-menus', async (page) => {
    const problems = []
    for (const b of await page.locator('.dock button[aria-haspopup]').all()) {
      if (!(await b.isVisible()) || !(await b.isEnabled())) continue
      const label = (await b.getAttribute('aria-label')) ?? ''
      await b.click()
      await page.waitForTimeout(250)
      for (const p of await inspect(page)) problems.push(`${label}: ${p}`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    return problems
  }],
  ['broken-file', async (page) => {
    await page.goto(view('C:\\Jobs\\Sweep\\Broken.pdf'))
    await page.waitForTimeout(3000)
  }],
  /*
   * AI agents beside the person (Aaron, 2026-11-24: "MULTIPLE agents ...
   * ALONGSIDE a human ... agent actions should NEVER steal focus"). Three
   * agents call at once through the mock's bridge while the sweep is the
   * person. Each step holds the promise as well as the look: the tab showing,
   * the sheet showing and the keyboard are the person's throughout.
   */
  ['agents', async (page) => {
    // A window as first opened: earlier steps left the sidebar folded on another panel, and it remembers.
    await page.evaluate(() => localStorage.clear())
    await page.goto(view(FILE))
    await shown(page).locator('.sheetrow').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1200)
    const problems = []
    const before = await person(page)
    const opened = await Promise.all(AGENTS.map((a, i) => agentCall(page, a, 'open_file', { path: AGENT_FILES[i], wait: true })))
    for (const [i, o] of opened.entries()) {
      if (o.opened !== true || o.yours !== true) problems.push(`agents: ${AGENTS[i].client} could not open its own PDF: ${JSON.stringify(o).slice(0, 160)}`)
    }
    const moved = await Promise.all([
      agentAct(page, AGENTS[0], 'go_to_page', { page: 4 }),
      agentAct(page, AGENTS[1], 'go_to_page', { page: 6 }),
      agentAct(page, AGENTS[2], 'zoom_to_region', { page: 2, rect: { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.5 } }),
      agentCall(page, AGENTS[0], 'screenshot', {}),
    ])
    if (moved[0].page !== 4 || moved[1].page !== 6) problems.push(`agents: each agent's page turn should land in its own PDF: ${JSON.stringify(moved.slice(0, 2)).slice(0, 200)}`)
    if (!/Tower A/.test(String(moved[0].file)) || !/Tower B/.test(String(moved[1].file))) problems.push('agents: a call went to the wrong PDF')
    if (typeof moved[3].dataUrl !== 'string') problems.push('agents: no picture of a PDF open in the background')
    await page.waitForTimeout(400)
    const after = await person(page)
    if (JSON.stringify(after) !== JSON.stringify(before)) problems.push(`agents: the person's view moved: ${JSON.stringify(before)} became ${JSON.stringify(after)}`)
    const seen = await page.evaluate(() => {
      const ws = document.querySelector('.wshost[data-showing="true"]')
      const tab = ws.querySelector('[data-tab][role="tab"]')?.getBoundingClientRect()
      const sum = ws.querySelector('.agentsummary')
      const r = sum?.getBoundingClientRect()
      return {
        summary: sum?.querySelector('.agentsummary-text')?.textContent ?? null,
        clipped: sum !== null && sum !== undefined && sum.scrollWidth > sum.clientWidth + 1,
        dots: [...ws.querySelectorAll('.agentsummary .agentdot')].map((d) => d.style.getPropertyValue('--agent-bright')),
        over: r !== undefined && tab !== undefined && r.left < tab.right - 1,
        tab: tab?.width ?? 0,
        flyouts: document.querySelectorAll('.agentflyout, [role="dialog"]').length,
        dock: (() => {
          const d = ws.querySelector('.workspace .agentsdock')?.getBoundingClientRect()
          const w = ws.querySelector('.workspace')?.getBoundingClientRect()
          return d === undefined || w === undefined ? null : { share: d.height / w.height, bottom: Math.abs(d.bottom - w.bottom) < 2, top: d.top > w.top + 100 }
        })(),
        left: ws.querySelectorAll('.side .agentspane, .side .agentcard').length,
        offered: ws.querySelector('.agentsdock-count')?.textContent ?? null,
        behind: document.querySelectorAll('.wshost[data-showing="false"]').length,
        inert: document.querySelectorAll('.wshost[data-showing="false"][inert]').length,
        tabs: [...ws.querySelectorAll('[data-tab][role="tab"] .tabname')].map((n) => n.textContent),
      }
    })
    if (seen.summary !== '3 AI sessions') problems.push(`agents: the title bar should say "3 AI sessions", says ${seen.summary ?? 'nothing'}`)
    if (seen.clipped) problems.push('agents: the title bar\'s summary of the sessions is cut off')
    if (new Set(seen.dots).size !== 3) problems.push('agents: the three sessions do not have three colours')
    if (seen.flyouts !== 0) problems.push('agents: something opened over the person\'s work when agents arrived')
    if (seen.left !== 0) problems.push('agents: the sessions are listed in the left pane; they belong in the bottom of the right sidebar')
    if (seen.dock === null) problems.push('agents: the right sidebar has no Agents part')
    else if (!seen.dock.bottom || !seen.dock.top || seen.dock.share < 0.25 || seen.dock.share > 0.55) problems.push(`agents: Agents should be the bottom third to half of the right sidebar, is ${JSON.stringify(seen.dock)}`)
    if (seen.offered !== '3 AI sessions') problems.push(`agents: the Agents header should say "3 AI sessions", says ${seen.offered ?? 'nothing'}`)
    if (seen.over) problems.push('agents: the sessions\' summary sits over the person\'s tab')
    if (seen.tab < 100) problems.push(`agents: the person's tab is squeezed to ${Math.round(seen.tab)} px`)
    if (seen.behind !== 3 || seen.inert !== 3) problems.push(`agents: ${seen.behind} PDFs live behind the one showing, ${seen.inert} of them inert (want 3 and 3)`)
    if (seen.tabs.join() !== 'Sweep set') problems.push(`agents: the person's strip should hold only their tab, holds ${seen.tabs.join()}`)
    // The list itself: every session by its whole name, none cut off, with its PDF.
    const list = await page.evaluate(() => [...document.querySelectorAll('.wshost[data-showing="true"] .agentcard')].map((c) => {
      const n = c.querySelector('.agentcard-name')
      return { name: n?.textContent, cut: n !== null && (n.scrollWidth > n.clientWidth + 1 || getComputedStyle(n).textOverflow === 'ellipsis'), files: [...c.querySelectorAll('.agentfile-name')].map((f) => f.textContent).join() }
    }))
    const want = 'Claude · Nokia Canada North Campus takeoff:Tower A|Claude · Level 2 ceilings:Tower B|ChatGPT · Clinic framing:Clinic'
    const got = list.map((c) => `${c.name}:${c.files}`).join('|')
    if (got !== want) problems.push(`agents: the Agents list should name each session with its PDF (${want}), lists ${got || 'nothing'}`)
    if (list.some((c) => c.cut)) problems.push('agents: a session\'s name is cut off in the Agents list')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agents-list.png`) })
    // Its header folds it down to one line and back, and the title bar's button brings it back too.
    await shown(page).locator('.agentsdock-head').click()
    await page.waitForTimeout(150)
    const folded = await page.evaluate(() => document.querySelector('.wshost[data-showing="true"] .agentsdock')?.getBoundingClientRect().height ?? 0)
    if (folded > 44 || await shown(page).locator('.agentcard').count() > 0) problems.push(`agents: folding Agents should leave one line, leaves ${Math.round(folded)} px`)
    await shown(page).locator('.agentsummary').click()
    await page.waitForTimeout(150)
    if (await shown(page).locator('.agentcard').count() !== 3) problems.push('agents: the title bar\'s button did not bring the Agents list back')
    return problems
  }],
  ['agents-typing', async (page) => {
    // The person types a sheet number while three agents act, one of them opening a panel.
    const problems = []
    const input = shown(page).getByPlaceholder('Find a sheet')
    await input.click()
    await page.keyboard.type('A6')
    const acting = Promise.all([
      agentAct(page, AGENTS[0], 'open_panel', { panel: 'search' }),
      agentAct(page, AGENTS[1], 'set_tool', { tool: 'select' }),
      agentAct(page, AGENTS[2], 'go_to_page', { page: 8 }),
      agentAct(page, AGENTS[0], 'create_scope', { label: 'ACT-1', scopeType: 'area' }),
    ])
    await page.keyboard.type('.0', { delay: 70 })
    await acting
    await page.keyboard.type('1', { delay: 70 })
    await page.waitForTimeout(450)
    const typed = await input.inputValue()
    if (typed !== 'A6.01') problems.push(`agents-typing: typed "A6.01" while agents worked, the field holds "${typed}"`)
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('placeholder'))
    if (focused !== 'Find a sheet') problems.push(`agents-typing: the keyboard left the field the person was typing in (now ${focused ?? 'nowhere'})`)
    problems.push(...await inspect(page))
    await input.fill('')
    await page.keyboard.press('Escape')
    return problems
  }],
  ['agent-own-view', async (page) => {
    /*
     * Aaron, 2026-11-26: "I can be navigating around, and then the agent
     * steals focus and jumps to where it's working ... the agent should also
     * not need to request approval to work within a sheet. It should be able
     * to just jump in and make changes." A session has a view of its own in
     * the person's PDF: it turns ITS sheet, frames ITS box, draws, scales and
     * deletes there, and nothing on screen moves and nothing is asked.
     */
    const problems = []
    const A = AGENTS[1]
    const here = async () => JSON.stringify({ ...(await person(page)), view: await page.evaluate(() => {
      const ws = document.querySelector('.wshost[data-showing="true"]')
      return { dock: ws?.querySelector('.dockbtn[aria-pressed="true"], .dockbtn.active')?.getAttribute('aria-label') ?? null, dialogs: document.querySelectorAll('[role="dialog"]').length }
    }) })
    const before = await here()
    const state0 = await agentCall(page, A, 'get_ui_state', { file: FILE })
    const still = async (what) => {
      await page.waitForTimeout(150)
      const now = await here()
      if (now !== before) problems.push(`agent-own-view: ${what} changed what the person has on screen: ${before} became ${now}`)
      if (await shown(page).locator('.agentsummary[data-needing="true"]').count() > 0) problems.push(`agent-own-view: ${what} asked the person for something`)
    }
    const ok = (what, out) => { if (typeof out?.error === 'string') problems.push(`agent-own-view: ${what} was refused: ${out.error.slice(0, 160)}`); return out ?? {} }

    ok('go_to_page', await agentAct(page, A, 'go_to_page', { page: 5, file: FILE })); await still('a session turning to another sheet')
    const mine = await agentCall(page, A, 'get_ui_state', { file: FILE })
    if (mine.pageIndex !== 5) problems.push(`agent-own-view: the session should be on sheet 5 of its own view, get_ui_state says ${mine.pageIndex}`)
    if (mine.person?.pageIndex !== state0.person?.pageIndex && mine.person?.pageIndex !== state0.pageIndex) problems.push(`agent-own-view: get_ui_state should say where the person is (${JSON.stringify(mine.person).slice(0, 120)})`)
    ok('zoom_to_region', await agentAct(page, A, 'zoom_to_region', { rect: { x0: 0.2, y0: 0.2, x1: 0.5, y1: 0.5 }, file: FILE })); await still('a session zooming')
    ok('set_tool', await agentAct(page, A, 'set_tool', { tool: 'area', file: FILE })); await still('a session picking a tool')
    ok('open_panel', await agentAct(page, A, 'open_panel', { panel: 'settings', file: FILE })); await still('a session asking for a panel')
    ok('set_layout_preview', await agentAct(page, A, 'set_layout_preview', { on: true, file: FILE })); await still('a session asking for the layout preview')
    ok('set_markup_visibility', await agentAct(page, A, 'set_markup_visibility', { redbeam: false, file: FILE })); await still('a session hiding markups in its screenshots')
    ok('set_markup_visibility', await agentAct(page, A, 'set_markup_visibility', { redbeam: true, file: FILE }))
    const shot = await agentCall(page, A, 'screenshot', { file: FILE })
    if (typeof shot.dataUrl !== 'string' || shot.dataUrl.length < 2000) problems.push(`agent-own-view: a session got no picture of its own sheet: ${JSON.stringify(shot).slice(0, 140)}`)
    await still('a session taking a screenshot')

    // It draws on ITS sheet with no `page`, sets that sheet's scale, and takes a markup away again.
    const scale = ok('set_calibration', await agentAct(page, A, 'set_calibration', { points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }], value: '20', unit: 'ft', file: FILE }))
    if (scale.page !== 5) problems.push(`agent-own-view: the scale should land on the session's sheet 5, landed on ${scale.page}`)
    await still('a session setting its sheet\'s scale')
    const ring = (x, y) => [[{ x, y }, { x: x + 0.1, y }, { x: x + 0.1, y: y + 0.08 }, { x, y: y + 0.08 }]]
    const made = ok('create_markup', await agentAct(page, A, 'create_markup', { kind: 'shape', rings: ring(0.25, 0.25), file: FILE }))
    if (made.page !== 5) problems.push(`agent-own-view: a markup with no page should land on the session's sheet 5, landed on ${made.page}`)
    await still('a session drawing on a sheet the person is not on')
    ok('select_markups', await agentAct(page, A, 'select_markups', { ids: [made.id], file: FILE })); await still('a session selecting')
    ok('begin_scale_region', await agentAct(page, A, 'begin_scale_region', { rect: { x0: 0.6, y0: 0.6, x1: 0.9, y1: 0.9 }, file: FILE })); await still('a session starting a scale region')
    ok('set_region_scale', await agentAct(page, A, 'set_region_scale', { feetPerPoint: 0.02, label: 'Detail 4', file: FILE })); await still('a session finishing a scale region')
    const after = await agentCall(page, A, 'get_ui_state', { file: FILE })
    if (!(Array.isArray(after.scaleRegions) && after.scaleRegions.length === 1)) problems.push(`agent-own-view: the session's sheet should have its one scale region: ${JSON.stringify(after.scaleRegions).slice(0, 140)}`)
    if (after.calibrated !== true) problems.push('agent-own-view: the session\'s sheet should report the scale it set')

    // The person moves about while the session works: its next call still lands on ITS sheet.
    await shown(page).locator('.viewport, .stage').first().click({ position: { x: 40, y: 40 } }).catch(() => {})
    await page.keyboard.press('PageDown')
    await page.waitForTimeout(700)
    const moved = await person(page)
    const movedTo = (await agentCall(page, null, 'get_ui_state', {})).pageIndex
    const again = ok('create_markup', await agentAct(page, A, 'create_markup', { kind: 'shape', rings: ring(0.5, 0.5), file: FILE }))
    if (again.page !== 5) problems.push(`agent-own-view: after the person turned the page, the session's markup should still land on its sheet 5, landed on ${again.page}`)
    await page.waitForTimeout(300)
    if (JSON.stringify(await person(page)) !== JSON.stringify(moved)) problems.push('agent-own-view: the session\'s call moved the person after they turned the page')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-own-view.png`) })
    /*
     * Looking in, the one way the person's view goes to a session's sheet:
     * they click the session's row for the PDF they are already in. On the
     * SLS (0.3.100, 2026-11-26) that click left the window where it was.
     */
    const row = shown(page).locator('.agentcard', { hasText: A.label }).locator('.agentfile', { hasText: 'your PDF' }).first()
    if (await row.count() === 0) problems.push('agent-own-view: the session has no row for the person\'s PDF it is working in')
    else {
      await row.scrollIntoViewIfNeeded().catch(() => {})
      await row.click()
      await page.waitForTimeout(900)
      const at = await agentCall(page, null, 'get_ui_state', {})
      if (at.pageIndex !== 5) problems.push(`agent-own-view: clicking the session's row for the PDF on screen should take the person to its sheet 5, they are on ${at.pageIndex}`)
      await agentCall(page, null, 'invoke_ui_action', { action: 'go_to_page', page: movedTo ?? 1 })
      await page.waitForTimeout(500)
    }
    // Tidy: its markups and region away, the person back where they were.
    for (const id of [made.id, again.id]) ok('delete_markup', await agentAct(page, A, 'delete_markup', { id, file: FILE }))
    const gone = await agentAct(page, A, 'list_markups', { file: FILE })
    if (Array.isArray(gone.markups) && gone.markups.some((m) => m.id === made.id || m.id === again.id)) problems.push('agent-own-view: a session could not delete its markup on a sheet the person is not showing')
    if (Array.isArray(after.scaleRegions) && after.scaleRegions[0] !== undefined) await agentAct(page, A, 'delete_scale_region', { id: after.scaleRegions[0].id, file: FILE })
    await page.keyboard.press('PageUp')
    await page.waitForTimeout(700)
    // Reading needs no asking either.
    const read = await agentAct(page, A, 'find_text', { query: 'CEILING', file: FILE })
    if (!Array.isArray(read.matches)) problems.push(`agent-own-view: an agent could not read the person's PDF: ${JSON.stringify(read).slice(0, 160)}`)
    return problems
  }],
  ['agent-watch', async (page) => {
    // The person looks in on a session: its card lists its PDFs by name, one click shows the PDF as a full tab of theirs, its cursor says what it is doing.
    const problems = []
    const card = shown(page).locator('.agentcard').first()
    const head = await card.locator('.agentcard-head').textContent().catch(() => null)
    if (head === null || !/Claude · Nokia Canada North Campus takeoff/.test(head)) problems.push(`agent-watch: the session's card should carry its whole name, reads "${head}"`)
    if (await card.getByRole('button', { name: 'End this session' }).count() !== 1) problems.push('agent-watch: the session\'s card has no End this session')
    // Folding a card away and back.
    await card.locator('.agentcard-head').click()
    await page.waitForTimeout(150)
    if (await card.locator('.agentfile').count() > 0) problems.push('agent-watch: clicking a session\'s name did not fold its PDFs away')
    await card.locator('.agentcard-head').click()
    await page.waitForTimeout(150)
    await card.locator('.agentfile').first().click()
    await page.waitForTimeout(1200)
    const showing = await page.evaluate(() => {
      const ws = document.querySelector('.wshost[data-showing="true"]')
      const t = ws?.querySelector('[data-tab][role="tab"].active')
      const n = t?.querySelector('.tabname')
      return {
        tab: n?.textContent ?? null, cut: n !== null && n !== undefined && n.scrollWidth > n.clientWidth + 1, mark: t?.querySelector('.tabmark')?.getAttribute('title') ?? null,
        list: ws?.querySelectorAll('.agentspane').length, row: ws?.querySelector('.agentfile.active .agentfile-name')?.textContent ?? null,
      }
    })
    if (showing.tab !== 'Tower A') problems.push(`agent-watch: picking a session's PDF should show it as the active tab, showing ${showing.tab ?? 'none'}`)
    if (showing.cut) problems.push('agent-watch: the active tab\'s name is cut off')
    if (!/Claude · Nokia Canada North Campus takeoff is operating this PDF/.test(showing.mark ?? '')) problems.push(`agent-watch: the tab of a session's PDF should carry the session's dot, carries ${showing.mark ?? 'none'}`)
    if (showing.list !== 1 || showing.row !== 'Tower A') problems.push('agent-watch: the Agents list should stay up, with the PDF being looked at marked, after picking a PDF from it')
    if (await page.locator('.agentflyout, [role="dialog"]').count() > 0) problems.push('agent-watch: looking in on a session opened something over the sheet')
    await agentAct(page, AGENTS[0], 'find_text', { query: 'CL-105' })
    await page.waitForTimeout(300)
    const searching = await page.evaluate(() => document.querySelector('.wshost[data-showing="true"] .agentcursor-doing')?.textContent)
    if (searching !== 'Searching for “CL-105”') problems.push(`agent-watch: the cursor's label should say what the session is doing now, reads "${searching ?? 'nothing'}"`)
    const made = await agentAct(page, AGENTS[0], 'create_markup', {
      kind: 'area', scope: 'ACT-1', rings: [[{ x: 0.2, y: 0.25 }, { x: 0.55, y: 0.25 }, { x: 0.55, y: 0.6 }, { x: 0.2, y: 0.6 }]],
    })
    await page.waitForTimeout(700)
    const cursor = await page.evaluate(() => {
      const c = document.querySelector('.wshost[data-showing="true"] .agentcursor')
      return c === null ? null : { mode: c.dataset.mode, text: c.textContent, colour: c.style.getPropertyValue('--agent') }
    })
    if (cursor === null) problems.push(`agent-watch: no cursor on the sheet after the agent drew (${JSON.stringify(made).slice(0, 140)})`)
    else {
      if (!/Claude · Nokia Canada North Campus takeoff/.test(cursor.text ?? '')) problems.push(`agent-watch: the cursor's label should name the session, reads "${cursor.text}"`)
      if (typeof made.error !== 'string' && cursor.mode !== 'on') problems.push(`agent-watch: the cursor should sit on the point drawn, is ${cursor.mode}`)
    }
    // Whose tab it is is the tab's dot; no bar of the agent's sits over the drawing (2026-12-04).
    if (await shown(page).locator('.agentbar, .agentinfobar').count() > 0) problems.push('agent-watch: a bar over the sheet says an agent drives this tab; the tab\'s dot says it')
    if (await shown(page).locator('.agentcard-foot button', { hasText: 'Make this tab mine' }).count() !== 1) problems.push('agent-watch: the session\'s card should offer "Make this tab mine" for the PDF showing')
    /*
     * Aaron, 2026-12-04: "Multiple toasts being covered". A label held at
     * an edge or docked steps out from under the status toast; none overlap.
     */
    const overlap = await page.evaluate(async () => {
      const ws = document.querySelector('.wshost[data-showing="true"]')
      const vp = ws?.querySelector('.viewport')
      if (vp == null) return 'no viewport'
      const toast = document.createElement('div')
      toast.className = 'statustoast'
      toast.setAttribute('data-sheet-notice', '')
      toast.style.cssText = 'left:0;right:0;transform:none;width:100%;max-width:none;top:0;height:120px;animation:none'
      vp.appendChild(toast)
      await new Promise((r) => setTimeout(r, 200))
      const t = toast.getBoundingClientRect()
      const hits = [...ws.querySelectorAll('.agentcursor:not([data-mode="on"]) .agentcursor-label')].filter((l) => {
        const r = l.getBoundingClientRect()
        return r.top < t.bottom && r.bottom > t.top && r.left < t.right && r.right > t.left
      }).length
      toast.remove()
      return hits === 0 ? null : `${hits} label(s) under it`
    })
    if (overlap !== null) problems.push(`agent-watch: a notice over the sheet covers an agent's label: ${overlap}`)
    const hit = await page.evaluate(() => {
      const c = document.querySelector('.wshost[data-showing="true"] .agentcursor-label')
      if (c === null) return null
      const r = c.getBoundingClientRect()
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agentcursors') !== null
    })
    if (hit === true) problems.push('agent-watch: the cursor label takes the pointer')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-in-its-tab.png`) })
    return problems
  }],
  ['agent-together', async (page) => {
    /*
     * Aaron, 2026-11-24: "I can be doing a manual takeoff while the agent
     * searches for references to a scope and highlights them for me. This
     * must work." The person is in their own PDF; a session marks it up as a
     * guest. Their tab gets its dot, nothing of theirs moves, and Ctrl+Z
     * does not take back the session's work.
     */
    const problems = []
    await shown(page).locator('[data-tab][role="tab"]').first().click()
    await page.waitForTimeout(900)
    // The sheet list says "no scale" beside a sheet once it has takeoff on it: that is the list telling the truth, not the view moving.
    const where = async () => { const p = await person(page); return JSON.stringify({ ...p, sheet: String(p.sheet).replace('no scale', '') }) }
    const before = await where()
    const scope = await agentAct(page, AGENTS[2], 'create_scope', { label: 'CL-105 references', scopeType: 'area', file: FILE })
    if (typeof scope.scopeId !== 'string') problems.push(`agent-together: a guest session could not add a scope: ${JSON.stringify(scope).slice(0, 160)}`)
    for (const [x, y] of [[0.22, 0.3], [0.5, 0.52]]) {
      const made = await agentAct(page, AGENTS[2], 'create_markup', { kind: 'area', scopeId: scope.scopeId, file: FILE, rings: [[{ x, y }, { x: x + 0.09, y }, { x: x + 0.09, y: y + 0.07 }, { x, y: y + 0.07 }]] })
      if (typeof made.error === 'string') problems.push(`agent-together: a guest session could not draw on the sheet showing: ${made.error.slice(0, 140)}`)
    }
    await page.waitForTimeout(500)
    if (await where() !== before) problems.push(`agent-together: the person's view moved while a session drew in their PDF: ${before} became ${await where()}`)
    // One dot per session in the PDF: this one, and the one that read it a step ago.
    const marks = await shown(page).locator('[data-tab][role="tab"] .tabmark').evaluateAll((els) => els.map((e) => e.getAttribute('title')))
    if (!marks.some((m) => /ChatGPT · Clinic framing is also working in this PDF · Drawing an area/.test(m ?? ''))) problems.push(`agent-together: the person's tab should carry a dot naming the guest session and what it is doing, carries ${JSON.stringify(marks)}`)
    const count = async () => { const l = await agentAct(page, AGENTS[2], 'list_markups', { file: FILE }); return Array.isArray(l.markups) ? l.markups.length : -1 }
    const had = await count()
    await shown(page).locator('.stage, canvas').first().click({ position: { x: 5, y: 5 } }).catch(() => {})
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(500)
    const kept = await count()
    if (kept !== had) problems.push(`agent-together: the person's Ctrl+Z took back a session's work (${had} markups became ${kept})`)
    /*
     * And the other half (SLS, 2026-11-25): the person draws, the session
     * draws after them, and Ctrl+Z takes back the person's markup, not the
     * session's and not nothing.
     */
    const kinds = async () => { const l = await agentAct(page, AGENTS[2], 'list_markups', { file: FILE }); return (Array.isArray(l.markups) ? l.markups : []).map((m) => m.kind).sort().join(',') }
    // Dimension is in the dock's Markup menu (option D), shown whenever no other tool is in hand.
    await page.keyboard.press('Escape')
    await shown(page).locator('.dock .dockseg button[aria-pressed]').first().click({ timeout: 3000 }).catch(() => {})
    await shown(page).locator('.dockmarkupbtn').first().click({ timeout: 3000 }).catch(() => {})
    await shown(page).locator('.dockmenu [role="menuitemradio"]', { hasText: 'Dimension' }).first().click({ timeout: 3000 }).catch((e) => problems.push('agent-together: no Dimension tool to draw with ' + String(e).slice(0, 300)))
    const box = await shown(page).locator('.viewport').boundingBox()
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.7)
    await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.7)
    await page.waitForTimeout(400)
    if (await count() !== had + 1) problems.push(`agent-together: the person's two clicks should have left one dimension (${had} markups became ${await count()})`)
    const after = await agentAct(page, AGENTS[2], 'create_markup', { kind: 'area', scopeId: scope.scopeId, file: FILE, rings: [[{ x: 0.7, y: 0.2 }, { x: 0.78, y: 0.2 }, { x: 0.78, y: 0.27 }, { x: 0.7, y: 0.27 }]] })
    if (typeof after.error === 'string') problems.push(`agent-together: a guest session could not draw after the person: ${after.error.slice(0, 140)}`)
    await page.waitForTimeout(300)
    const both = await kinds()
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(500)
    const left = await kinds()
    if (left.split(',').length !== both.split(',').length - 1 || left.includes('dimension')) problems.push(`agent-together: the person's Ctrl+Z should take back their own dimension and only that (${both} became ${left})`)
    const mine = await agentAct(page, AGENTS[2], 'undo', { file: FILE })
    await page.waitForTimeout(300)
    if (typeof mine.undid !== 'string' || await count() !== had) problems.push(`agent-together: the session's undo should take back the area it drew after the person: ${JSON.stringify(mine).slice(0, 160)}`)
    /*
     * One markup for a sheet the person is not on (Aaron, 2026-11-25: agents
     * "can work independently of the user ... even on the same document").
     * It is written there in the background: nothing asked, nothing moved.
     */
    const elsewhere = await agentAct(page, AGENTS[2], 'create_markup', { kind: 'area', scopeId: scope.scopeId, file: FILE, page: 3, rings: [[{ x: 0.2, y: 0.2 }, { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.3 }, { x: 0.2, y: 0.3 }]] })
    await page.waitForTimeout(400)
    if (typeof elsewhere.error === 'string' || typeof elsewhere.id !== 'string') problems.push(`agent-together: a guest session could not add a markup to a sheet the person is not showing: ${JSON.stringify(elsewhere).slice(0, 200)}`)
    if (await shown(page).locator('.agentsummary[data-needing="true"]').count() > 0) problems.push('agent-together: the person was asked about a markup on another sheet')
    if (await where() !== before) problems.push(`agent-together: the person's view moved for a markup on another sheet: ${before} became ${await where()}`)
    const listed = await agentAct(page, AGENTS[2], 'list_markups', { file: FILE })
    if (!(Array.isArray(listed.markups) && listed.markups.some((m) => m.id === elsewhere.id))) problems.push('agent-together: the markup for another sheet is not in the document')
    // And it is the session's to take back, like anything else it drew.
    const back = await agentAct(page, AGENTS[2], 'undo', { file: FILE })
    await page.waitForTimeout(300)
    if (typeof back.undid !== 'string' || await count() !== had) problems.push(`agent-together: the session could not undo its markup on another sheet: ${JSON.stringify(back).slice(0, 160)}`)
    await page.keyboard.press('Escape')
    const undone = await agentAct(page, AGENTS[2], 'undo', { file: FILE })
    await page.waitForTimeout(300)
    if (typeof undone.undid !== 'string' || await count() !== had - 1) problems.push(`agent-together: a guest session could not undo its own last markup: ${JSON.stringify(undone).slice(0, 160)}`)
    if (await where() !== before) problems.push('agent-together: a session\'s undo moved the person\'s view')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-together.png`) })
    return problems
  }],
  ['agent-offer', async (page) => {
    /*
     * Issue #301: asked to show the person a sheet, a session offers it with
     * a Go button (Aaron, 2026-12-26). Nothing moves until they press it.
     */
    const problems = []
    await shown(page).locator('[data-tab][role="tab"]').first().click()
    await page.waitForTimeout(600)
    const at = async () => (await person(page)).sheet
    const before = JSON.stringify(await person(page))
    const offer = shown(page).locator('.sheetoffer')
    const made = await agentAct(page, AGENTS[2], 'show_sheet', { file: FILE, sheet: 'A6.01' })
    await page.waitForTimeout(400)
    if (made.offered !== true) problems.push(`agent-offer: the offer was refused: ${JSON.stringify(made).slice(0, 160)}`)
    if (JSON.stringify(await person(page)) !== before) problems.push(`agent-offer: the person's view moved before they pressed Go: ${before} became ${JSON.stringify(await person(page))}`)
    if (!/wants to show you\s*A6\.01/.test(await offer.innerText().catch(() => ''))) problems.push(`agent-offer: the offer should name the sheet, says ${await offer.innerText().catch(() => 'nothing')}`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-offer-up.png`) })
    // A second replaces the first; closing it moves nothing.
    await agentAct(page, AGENTS[2], 'show_sheet', { file: FILE, page: 6 })
    await page.waitForTimeout(300)
    if (await offer.count() !== 1) problems.push(`agent-offer: one session should have one offer up, has ${await offer.count()}`)
    await offer.locator('.sheetoffer-close').click()
    await page.waitForTimeout(300)
    if (await offer.count() !== 0) problems.push('agent-offer: X did not close the offer')
    if (JSON.stringify(await person(page)) !== before) problems.push('agent-offer: closing the offer moved the view')
    await agentAct(page, AGENTS[2], 'show_sheet', { file: FILE, sheet: 'A6.01' })
    await offer.getByRole('button', { name: 'Go to A6.01' }).click()
    await page.waitForTimeout(900)
    if (!String(await at()).includes('A6.01')) problems.push(`agent-offer: Go should turn to A6.01, the sheet showing is ${await at()}`)
    if (await offer.count() !== 0) problems.push('agent-offer: the offer stayed up after Go')
    const again = await agentAct(page, AGENTS[2], 'show_sheet', { file: FILE, sheet: 'A6.01' })
    if (again.alreadyShowing !== true) problems.push(`agent-offer: a sheet already on screen needs no offer: ${JSON.stringify(again).slice(0, 160)}`)
    // Back where the next steps expect to be.
    await shown(page).getByText('COVER SHEET', { exact: true }).first().click()
    await page.waitForTimeout(600)
    return problems
  }],
  ['agent-finish', async (page) => {
    // A session waits at a gate, then finishes: what it wrote goes to the person's strip, what it only read closes, and nothing is left to referee.
    const problems = []
    const before = await person(page)
    await agentAct(page, AGENTS[0], 'wait_for_person', { for: 'approve the scope definition' })
    await page.waitForTimeout(250)
    const waiting = await shown(page).locator('.agentsummary-text').textContent().catch(() => null)
    if (waiting !== '3 AI sessions · 1 waiting for you') problems.push(`agent-finish: the title bar should say a session is waiting, says ${waiting ?? 'nothing'}`)
    const why = await shown(page).locator('.agentcard[data-state="waiting"] .agentcard-status').allTextContents()
    if (why.join() !== 'Waiting for you: approve the scope definition') problems.push(`agent-finish: a waiting session's card should say what it waits for, says ${why.join() || 'nothing'}`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-waiting.png`) })
    const ended = await agentAct(page, AGENTS[0], 'end_session', { summary: 'Takeoff saved in Tower A: 1 scope, 1 area.' })
    if (JSON.stringify(ended.handedBack) !== JSON.stringify([AGENT_FILES[0]])) problems.push(`agent-finish: the PDF the session wrote in should be handed back: ${JSON.stringify(ended).slice(0, 200)}`)
    await agentCall(page, AGENTS[1], 'agent_bye', {})
    await page.waitForTimeout(900)
    const strip = await page.evaluate(() => ({
      mine: [...document.querySelectorAll('.wshost[data-showing="true"] [data-tab][role="tab"]')].map((t) => `${t.querySelector('.tabname')?.textContent}${t.querySelector('.tabmark') ? '*' : ''}`),
      summary: document.querySelector('.wshost[data-showing="true"] .agentsummary-text')?.textContent ?? null,
      cursors: [...document.querySelectorAll('.wshost[data-showing="true"] .agentcursor')].map((c) => c.dataset.agent),
      asks: document.querySelectorAll('.agentinfobar[role="alert"], .agentflyout, [role="dialog"]').length,
    }))
    if (strip.mine.join('|') !== 'Sweep set*|Tower A*') problems.push(`agent-finish: the person's strip should hold their PDF and the one handed back, each with its dot: ${strip.mine.join('|')}`)
    if (strip.summary !== '1 AI session') problems.push(`agent-finish: the title bar should count the one session still at work, says ${strip.summary ?? 'nothing'}`)
    if (strip.cursors.some((c) => /Nokia|Level 2/.test(c ?? ''))) problems.push('agent-finish: a finished session still has a cursor on the sheet')
    if (strip.asks !== 0) problems.push('agent-finish: a session finishing put something in front of the person')
    if (JSON.stringify(await person(page)) !== JSON.stringify(before)) problems.push('agent-finish: the person\'s view moved when sessions finished')
    if (await shown(page).locator('.agentcard:not(.finished)').count() !== 1 || await shown(page).locator('.agentcard.finished').count() !== 2) problems.push('agent-finish: the Agents list should hold one session at work and two finished')
    const list = (await shown(page).locator('.agentcard.finished').allTextContents()).join(' ')
    for (const want of ['Takeoff saved in Tower A: 1 scope, 1 area.', 'Now in your tabs', 'Only read, so closed', 'Tower B', 'its app closed']) {
      if (!String(list).includes(want)) problems.push(`agent-finish: the Finished list should say "${want}"`)
    }
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-finished.png`) })
    return problems
  }],
  ['agents-start', async (page) => {
    // The person closes their own PDFs. The session still at work carries on, listed on the start page.
    const problems = []
    for (let i = 0; i < 2; i++) {
      await shown(page).locator('[data-tab][role="tab"]:not(.tucked) .tabclose').first().click({ force: true })
      await page.waitForTimeout(1300)
    }
    const card = page.locator('.agentsonstart')
    if (await card.count() === 0) problems.push('agents-start: the start page does not list the session still at work')
    else if (await card.locator('.agentsonstart-open').count() !== 1) problems.push('agents-start: the card should list the one PDF a session still has open')
    const still = await agentAct(page, AGENTS[2], 'list_markups', {})
    if (typeof still.error === 'string') problems.push(`agents-start: an agent's PDF stopped answering once the person had no tab: ${still.error.slice(0, 120)}`)
    const closed = await agentAct(page, AGENTS[2], 'close_tab', {})
    if (closed.closed === undefined) problems.push(`agents-start: an agent could not close its own tab: ${JSON.stringify(closed).slice(0, 140)}`)
    await page.waitForTimeout(400)
    // With nothing of theirs open, a session's offer of a sheet (#301) is on the start page, and Go opens its PDF there.
    await agentCall(page, AGENTS[2], 'open_file', { path: AGENT_FILES[2], wait: true })
    await agentAct(page, AGENTS[2], 'show_sheet', { file: AGENT_FILES[2], page: 6 })
    await page.waitForTimeout(400)
    const offer = page.locator('.sheetoffer')
    if (await shown(page).count() !== 0) problems.push('agents-start: an offer of a sheet opened its PDF before the person pressed Go')
    if (!(await offer.innerText().catch(() => '')).includes('in Clinic')) problems.push(`agents-start: the offer should name its PDF, says ${await offer.innerText().catch(() => 'nothing')}`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}agent-offer-start.png`) })
    await offer.locator('.primarybtn').click()
    await shown(page).locator('.sheetrow').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const there = await person(page)
    if (!String(there.sheet).includes('A6.10')) problems.push(`agents-start: Go should open Clinic at A6.10, the sheet showing is ${there.sheet}`)
    return problems
  }],
  /*
   * The update offer is a chip beside Settings at the foot of the sidebar
   * (Aaron, 2026-11-26: the floating card sat on top of the agent banner).
   * Pressing it downloads without taking focus; once staged it asks for a restart.
   */
  ['update-chip', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.evaluate(() => { window.__sweepUpdate = '9.9.9' })
    await button(page, 'Settings').last().click()
    await page.getByRole('button', { name: 'Check for updates' }).click()
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    const chip = page.locator('.side [data-testid="update-chip"]')
    if (await chip.count() !== 1) return ['update-chip: no chip beside Settings once an update was found']
    if (!(await chip.innerText()).includes('Ready to update')) problems.push(`update-chip: says "${await chip.innerText()}"`)
    if (await page.locator('.update-offer').count() > 0) problems.push('update-chip: the floating update card is still drawn')
    problems.push(...await inspect(page))
    await chip.click()
    await page.waitForTimeout(300)
    if (await page.evaluate(() => document.activeElement?.dataset?.testid === 'update-chip')) problems.push('update-chip: pressing it took focus')
    if (!(await chip.innerText()).startsWith('Updating')) problems.push(`update-chip: while downloading it says "${await chip.innerText()}"`)
    await page.screenshot({ path: join(out, `${shotPrefix}update-chip-downloading.png`) })
    await page.evaluate(() => window.__sweepUpdateGo?.())
    await page.waitForTimeout(300)
    if (!(await chip.innerText()).includes('Restart to update')) problems.push(`update-chip: once staged it says "${await chip.innerText()}"`)
    return problems
  }],
  /**
   * Kenneth, 2026-11-26: a cloud and a text box made in Bluebeam select,
   * recolour from their menu and drag like REDBEAM's own.
   */
  ['held-markup', async (page) => {
    const problems = []
    await page.goto(view('C:\\Jobs\\Sweep\\Held sheet.pdf'))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const held = () => page.evaluate(() => (window.__redbeam.markups ?? []).filter((m) => m.kind === 'annot')
      .map((m) => ({ id: m.id, ring: m.rings[0], color: m.content?.annot?.color ?? null, nm: m.content?.adopted?.nm })))
    const list = await held()
    if (list.length !== 2) return [`held-markup: ${list.length} held markup(s) on the sheet, expected the cloud and the text box`]
    const cloud = list.find((m) => m.nm === 'SWEEPCLOUD000001')
    if (cloud === undefined) return ['held-markup: the Bluebeam cloud was not held']
    // A Bluebeam markup gives its sheet's row a dot in its own colour.
    const rowDots = await page.locator('.sheetrow').first().locator('.sheetdot:not(.unscoped)').count()
    if (rowDots === 0) problems.push('held-markup: the sheet list shows no dot for the Bluebeam markups on the sheet')
    const toScreen = async (p) => {
      const vp = await page.locator('.viewport').boundingBox()
      const v = await page.evaluate(() => ({ ...window.__redbeam.view(), w: window.__redbeam.page.width, h: window.__redbeam.page.height }))
      return { x: vp.x + p.x * v.zoom * v.w - v.ox, y: vp.y + p.y * v.zoom * v.h - v.oy }
    }
    const mid = (ring) => ({ x: ring.reduce((a, p) => a + p.x, 0) / ring.length, y: ring.reduce((a, p) => a + p.y, 0) / ring.length })
    // Clouds are hit on their outline's inside too: aim between the centre and an edge.
    const at = await toScreen(mid(cloud.ring))
    await page.mouse.click(at.x, at.y, { button: 'right' })
    await page.waitForTimeout(300)
    const menu = page.locator('.menunote', { hasText: 'Made in Bluebeam' })
    if (await menu.count() !== 1) return ['held-markup: right-clicking the cloud did not open its menu']
    const chips = page.getByRole('menuitemradio', { name: 'Blue' })
    if (await chips.count() < 1) problems.push('held-markup: no Blue swatch in the menu')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}held-markup-menu.png`) })
    await chips.first().click()
    await page.waitForTimeout(800)
    const after = (await held()).find((m) => m.nm === 'SWEEPCLOUD000001')
    if (after?.color !== '#0070ff') problems.push(`held-markup: picking Blue left its colour ${after?.color}`)
    await page.screenshot({ path: join(out, `${shotPrefix}held-markup-blue.png`) })
    // Dragged: it moves, and stays one markup.
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) { await page.mouse.move(at.x + i * 10, at.y + i * 5); await page.waitForTimeout(16) }
    await page.mouse.up()
    await page.waitForTimeout(800)
    const moved = (await held()).find((m) => m.nm === 'SWEEPCLOUD000001')
    if (moved === undefined || Math.abs(moved.ring[0].x - cloud.ring[0].x) < 1e-4) problems.push('held-markup: dragging the cloud did not move it')
    if ((await held()).length !== 2) problems.push('held-markup: dragging left a copy behind')
    await page.screenshot({ path: join(out, `${shotPrefix}held-markup-moved.png`) })
    await page.keyboard.press('Escape')
    return problems
  }],
  /**
   * The Bluebeam sort (0.3.148, Aaron 2026-11-30): a Bluebeam takeoff opens
   * with its measurements pending and its plain rectangles held, the pane
   * offers the sort, the panel groups them the way Revu does, and bringing
   * them in makes the scopes in one undo step.
   */
  ['bluebeam-sort', async (page) => {
    const problems = []
    await page.goto(view('C:\\Jobs\\Sweep\\Bluebeam takeoff.pdf'))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    const offer = page.locator('.es-ib', { hasText: 'not in a scope yet' })
    try { await offer.first().waitFor({ timeout: 10000 }) } catch { return ['bluebeam-sort: the Takeoff pane did not offer the sort on open'] }
    if (!(await offer.first().innerText()).includes('12 Bluebeam markups')) problems.push(`bluebeam-sort: the offer says "${await offer.first().innerText()}", expected 12 markups (10 measured, 2 rectangles)`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}bluebeam-sort-offer.png`) })
    await page.getByRole('button', { name: 'Sort into scopes…' }).click()
    const panel = page.locator('.bbsort')
    try { await panel.waitFor({ timeout: 5000 }) } catch { return [...problems, 'bluebeam-sort: Sort into scopes… did not open the panel'] }
    const names = await page.locator('.bbsort-g .es-rowname').allInnerTexts()
    const want = ['ACT-1 2x2 lay-in', 'Count Measurement', 'WD-2 wood baffle', 'Rectangle (green)']
    if (JSON.stringify(names) !== JSON.stringify(want)) problems.push(`bluebeam-sort: groups ${JSON.stringify(names)}, expected ${JSON.stringify(want)}`)
    const foot = page.locator('.bbsort-foot .es-btn.primary')
    if (!(await foot.innerText()).startsWith('Bring in 3 groups (10 markups)')) problems.push(`bluebeam-sort: the button says "${await foot.innerText()}"`)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}bluebeam-sort-panel.png`) })
    // The rectangles: picked, they are selected on the sheet.
    await page.locator('.bbsort-head', { hasText: 'Rectangle (green)' }).click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(out, `${shotPrefix}bluebeam-sort-picked.png`) })
    await foot.click()
    try { await panel.waitFor({ state: 'detached', timeout: 8000 }) } catch { return [...problems, 'bluebeam-sort: bringing them in did not close the panel'] }
    await page.waitForTimeout(800)
    const scopes = await page.evaluate(() => (window.__redbeam.scopes ?? []).map((s) => s.label).sort())
    for (const l of ['ACT-1 2x2 lay-in', 'Count Measurement', 'WD-2 wood baffle']) {
      if (!scopes.includes(l)) problems.push(`bluebeam-sort: no scope ${l} after bringing them in (${JSON.stringify(scopes)})`)
    }
    if (scopes.includes('Rectangle (green)')) problems.push('bluebeam-sort: the plain rectangles became a scope')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}bluebeam-sort-done.png`) })
    // One undo step takes it all back, the scopes too.
    await page.locator('.viewport').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(1200)
    const back = await page.evaluate(() => (window.__redbeam.scopes ?? []).map((s) => s.label))
    if (back.some((l) => l === 'ACT-1 2x2 lay-in' || l === 'WD-2 wood baffle')) problems.push(`bluebeam-sort: one undo left the scopes ${JSON.stringify(back)}`)
    return problems
  }],
  /*
   * The note tools (0.3.115, Kenneth 2026-11-26): a text box, a cloud, a
   * cloud with a leader, an arrow, a rectangle, an ellipse, a polygon and a
   * pen stroke, each drawn the way a person draws it; the property strip
   * over the dock, for the tool and then for a selected note.
   */
  ['notes', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const at = (nx, ny) => page.evaluate(([a, b]) => {
      const rb = window.__redbeam
      const v = rb.view(), w = rb.page.width, h = rb.page.height
      const r = document.querySelector('.stage').getBoundingClientRect()
      return { x: r.left + a * w * v.zoom - v.ox, y: r.top + b * h * v.zoom - v.oy }
    }, [nx, ny])
    const drag = async (a, b, steps = 6) => {
      const p = await at(...a), q = await at(...b)
      await page.mouse.move(p.x, p.y)
      await page.mouse.down()
      await page.mouse.move(q.x, q.y, { steps })
      await page.mouse.up()
      await page.waitForTimeout(400)
    }
    const click = async (a) => { const p = await at(...a); await page.mouse.click(p.x, p.y); await page.waitForTimeout(150) }
    const notes = () => page.evaluate(() => (window.__redbeam.markups ?? []).filter((m) => m.kind === 'note')
      .map((m) => ({ id: m.id, shape: m.content?.shape, text: m.content?.text, color: m.content?.color, ring: m.rings[0] })))
    // Every markup tool is in the dock's Markup menu; with one in hand the button names it.
    const markupTool = async (name) => {
      await page.locator('.dock .dockmarkupbtn').filter({ visible: true }).first().click()
      // By the row's own words: its accessible name also carries the key.
      await page.locator('.dockmenu [role="menuitemradio"]').filter({ has: page.locator('.grow', { hasText: new RegExp(`^${name}$`) }) }).first().click()
      await page.waitForTimeout(200)
    }

    await markupTool('Text')
    await drag([0.06, 0.08], [0.3, 0.14])
    const editor = page.locator('textarea.notetextedit')
    if (await editor.count() !== 1) problems.push('notes: no text box opened for typing')
    else {
      await page.keyboard.type('VERIFY CEILING HEIGHT with architect')
      await page.screenshot({ path: join(out, `${shotPrefix}notes-typing.png`) })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(600)
    }
    await markupTool('Cloud')
    await drag([0.4, 0.08], [0.58, 0.25])
    // A cloud with a leader: the cloud, then where its text goes.
    await page.keyboard.press('q')
    await drag([0.64, 0.08], [0.8, 0.2])
    await click([0.86, 0.3])
    if (await editor.count() !== 1) problems.push('notes: the cloud\'s leader opened no text box')
    else {
      await page.keyboard.type('RFI 12: confirm grid')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(600)
    }
    // A leader: from what it points at to where its text goes.
    await markupTool('Leader')
    await drag([0.12, 0.3], [0.24, 0.4])
    if (await editor.count() !== 1) problems.push('notes: the leader opened no text box')
    else {
      await page.keyboard.type('Bulkhead by others')
      await page.screenshot({ path: join(out, `${shotPrefix}notes-leader-typing.png`) })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(600)
    }
    await page.keyboard.press('r')
    await drag([0.4, 0.35], [0.52, 0.48])
    await page.keyboard.press('e')
    await drag([0.58, 0.35], [0.72, 0.48])
    await page.keyboard.press('n')
    await click([0.78, 0.4]); await click([0.92, 0.44]); await click([0.86, 0.56])
    { const p = await at(0.86, 0.56); await page.mouse.dblclick(p.x, p.y) }
    await page.waitForTimeout(400)
    await page.keyboard.press('p')
    {
      const pts = [[0.1, 0.62], [0.14, 0.7], [0.18, 0.63], [0.22, 0.72], [0.27, 0.64]]
      const first = await at(...pts[0])
      await page.mouse.move(first.x, first.y)
      await page.mouse.down()
      for (const q of pts.slice(1)) { const s = await at(...q); await page.mouse.move(s.x, s.y, { steps: 8 }) }
      await page.mouse.up()
      await page.waitForTimeout(400)
    }
    const strip = page.getByRole('toolbar', { name: 'Markup properties' })
    if (await strip.count() !== 1) problems.push('notes: no property strip while the pen is in hand')
    // Closer, so the screenshot shows what was drawn.
    await page.keyboard.press('z')
    await drag([0.03, 0.03], [0.97, 0.6])
    await page.waitForTimeout(1200)
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}notes-drawn.png`) })

    const list = await notes()
    const shapes = list.map((n) => n.shape).sort().join(',')
    const want = ['arrow', 'callout', 'cloud', 'ellipse', 'pen', 'polygon', 'rect', 'text'].join(',')
    if (shapes !== want) problems.push(`notes: drew ${shapes || 'nothing'}, expected ${want}`)
    const text = list.find((n) => n.shape === 'text')
    if (text !== undefined && text.text !== 'VERIFY CEILING HEIGHT with architect') problems.push(`notes: the text box holds "${text.text}"`)
    for (const [shape, want] of [['callout', 'RFI 12: confirm grid'], ['arrow', 'Bulkhead by others']]) {
      const n = list.find((x) => x.shape === shape)
      if (n !== undefined && n.text !== want) problems.push(`notes: the ${shape} holds "${n.text}", expected "${want}"`)
    }

    // Select the cloud and make it blue from the strip.
    await page.keyboard.press('Escape')
    await page.keyboard.press('v')
    await click([0.49, 0.165])
    const selStrip = page.locator('.notestrip')
    if (await selStrip.count() !== 1) problems.push('notes: selecting the cloud showed no property strip')
    else {
      await page.getByRole('radio', { name: '#1f6fd6' }).click()
      await page.waitForTimeout(600)
      const cloud = (await notes()).find((n) => n.shape === 'cloud')
      if (cloud?.color !== '#1f6fd6') problems.push(`notes: the cloud is ${cloud?.color} after picking blue`)
      problems.push(...await inspect(page))
      await page.screenshot({ path: join(out, `${shotPrefix}notes-selected.png`) })
    }
    // A drag in Select over no markups picks the sheet's words instead.
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(out, `${shotPrefix}notes-blue.png`) })
    await drag([0.05, 0.85], [0.6, 0.98])
    await page.keyboard.press('Escape')
    return problems
  }],
  /*
   * Bulk delete (Osaze, 2026-11-30): a scope and its markups go in one step
   * from the scope's row (Delete key or right-click), everything from the
   * file's menu, each behind one confirm and back with one Ctrl+Z. Agents
   * get the same in one call.
   */
  /*
   * Scale regions stay on the sheet through pan and zoom (Aaron, 2026-12-04).
   * The region painter added the scroll offset where the viewer subtracts it,
   * so the dashed box and its label slid against the drawing on every move.
   * Each view: the label's solid fill must sit on the overlay exactly where
   * the region's top-left corner of the SHEET is.
   */
  ['region-anchor', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    await act('begin_scale_region', { rect: { x0: 0.3, y0: 0.35, x1: 0.7, y1: 0.65 } })
    const set = await act('set_region_scale', { feetPerPoint: 1 / 72, label: 'Anchor' })
    if (set.error !== undefined) return [`region-anchor: could not set a region: ${JSON.stringify(set).slice(0, 140)}`]
    const stage = await page.locator('.stage').boundingBox()
    const check = async (what) => {
      await page.waitForTimeout(400)
      const hit = await page.evaluate(() => {
        const rb = window.__redbeam
        const v = rb.view(), w = rb.page.width, h = rb.page.height
        const sx = 0.3 * w * v.zoom - v.ox, sy = 0.35 * h * v.zoom - v.oy
        const c = document.querySelector('.stage canvas:not(.rb-raster)')
        const r = c.getBoundingClientRect()
        const k = c.width / r.width
        // Inside the label's solid fill, just in from the corner.
        const px = c.getContext('2d').getImageData(Math.round((sx + 4) * k), Math.round((sy + 8) * k), 1, 1).data
        return { sx, sy, w: r.width, h: r.height, px: [...px] }
      })
      if (hit.sx < 0 || hit.sy < 0 || hit.sx > hit.w - 20 || hit.sy > hit.h - 20) { problems.push(`region-anchor: after ${what} the region's corner is off screen, so nothing was checked`); return }
      const [r, g, b, a] = hit.px
      if (!(a > 60 && r > g + 60 && r > b + 60)) problems.push(`region-anchor: after ${what} the region's label is not on its corner of the sheet (${Math.round(hit.sx)}, ${Math.round(hit.sy)}) px ${hit.px.join(',')}`)
    }
    await check('opening')
    await page.mouse.move(stage.x + stage.width * 0.6, stage.y + stage.height * 0.6)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -120)
    await page.keyboard.up('Control')
    await check('zooming in')
    await page.screenshot({ path: join(out, `${shotPrefix}region-anchor-zoomed.png`) })
    await page.mouse.wheel(0, 60)
    await check('scrolling down')
    await page.mouse.wheel(-40, 0)
    await check('scrolling across')
    await page.screenshot({ path: join(out, `${shotPrefix}region-anchor-panned.png`) })
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 120)
    await page.keyboard.up('Control')
    await check('zooming out')
    const regions = (await page.evaluate(() => window.__sweepAgent(null, 'get_ui_state', {}))).scaleRegions ?? []
    for (const reg of regions) await act('delete_scale_region', { id: reg.id })
    return problems
  }],
  /*
   * create_scope with no product makes a plain custom assembly, not a baffle
   * (#144, #239); create_markups cutouts with a scopeId cut only that scope's
   * areas, so the same opening for two overlapping scopes lands once in each
   * (#145, #238). Their numbers then save by themselves with no "could not
   * store" notice (every no-product area scope failed to, 0.3.177 to 0.3.182).
   */
  ['scoped-cutouts', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const a = await act('create_scope', { label: 'CUT-A', scopeType: 'area' })
    const b = await act('create_scope', { label: 'CUT-B', scopeType: 'area' })
    if (typeof a.scopeId !== 'string' || typeof b.scopeId !== 'string') return [`scoped-cutouts: could not add scopes: ${JSON.stringify(a).slice(0, 160)}`]
    const listed = (await act('list_scopes', {})).scopes ?? []
    const madeA = listed.find((x) => x.scopeId === a.scopeId || x.id === a.scopeId)
    const productA = madeA?.productType ?? madeA?.specifications?.productType
    if (productA !== 'custom_assembly') problems.push(`scoped-cutouts: an area scope with no productType came out as ${JSON.stringify(productA)}, not custom_assembly`)
    const rect = (x0, y0, x1, y1) => [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]]
    await act('create_markup', { kind: 'area', scopeId: a.scopeId, rings: rect(0.2, 0.2, 0.4, 0.4) })
    await act('create_markup', { kind: 'area', scopeId: b.scopeId, rings: rect(0.2, 0.2, 0.4, 0.4) })
    const hole = rect(0.25, 0.25, 0.28, 0.28)
    const r = await act('create_markups', { markups: [{ kind: 'cutout', scopeId: a.scopeId, rings: hole }, { kind: 'cutout', scopeId: b.scopeId, rings: hole }] })
    if (r.error !== undefined) problems.push(`scoped-cutouts: one cutout per scope failed: ${r.error}`)
    else {
      const rows = (r.results ?? r.markups ?? []).filter((x) => x.kind === 'cutout')
      if (rows.length !== 2 || rows.some((x) => (x.cut ?? []).length !== 1)) problems.push(`scoped-cutouts: each cutout should cut one area: ${JSON.stringify(rows).slice(0, 240)}`)
    }
    const failed = await page.locator('.statustoast', { hasText: 'could not' }).first().waitFor({ timeout: 4000 }).then(() => true, () => false)
    if (failed) problems.push(`scoped-cutouts: saving the scopes' quantities failed: ${await page.locator('.statustoast').first().innerText().catch(() => '')}`)
    for (const sc of [a, b]) {
      const ms = (await act('list_markups', { scopeId: sc.scopeId })).markups ?? []
      for (const m of ms) await act('delete_markup', { id: m.id ?? m.markupId })
      await act('archive_scope', { scopeId: sc.scopeId })
    }
    return problems
  }],
  /*
   * Agent notes and pattern starts (0.3.164): create_note lands on the page
   * it names, not the one showing (#225); a text box is resized with
   * update_markup rings (#224); a pattern start picked exactly on an area's
   * edge is taken (#236).
   */
  ['agent-notes', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    const made = await act('create_note', { shape: 'text', page: 1, rect: { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.14 }, text: 'Sweep note' })
    if (made.error !== undefined) return [`agent-notes: create_note failed: ${made.error}`]
    if (made.page !== 1) problems.push(`agent-notes: create_note with page 1 landed on page ${made.page}`)
    const wider = [[{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.15 }, { x: 0.1, y: 0.15 }]]
    const resized = await act('update_markup', { id: made.id, rings: wider, fontPt: 8 })
    if (resized.error !== undefined) problems.push(`agent-notes: update_markup rings on a text box failed: ${resized.error}`)
    await act('delete_markup', { id: made.id })
    /*
     * A close-up of another sheet draws the notes on it (#226, #231): a red
     * box on page 1, pictured while page 0 shows, must come out red.
     */
    const boxNote = await act('create_note', { shape: 'rect', page: 1, rect: { x0: 0.6, y0: 0.6, x1: 0.8, y1: 0.8 }, color: '#ff0000', fill: '#ff0000' })
    if (boxNote.error !== undefined) problems.push(`agent-notes: a rect note failed: ${boxNote.error}`)
    else {
      const shot = await page.evaluate(() => window.__sweepAgent(null, 'screenshot', { page: 1, region: { x0: 0.55, y0: 0.55, x1: 0.85, y1: 0.85 }, overlay: true, width: 300 }))
      const red = typeof shot.dataUrl !== 'string' ? -1 : await page.evaluate(async (url) => {
        const img = new Image()
        img.src = url
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] < 120 && d[i + 2] < 120) n++
        return n
      }, shot.dataUrl)
      if (red < 200) problems.push(`agent-notes: a close-up of page 1 left out the red note on it (${red} red pixels): ${JSON.stringify(shot).slice(0, 120)}`)
      // The sheet list shows the note's colour on its row, and drops it with the note.
      const dots = () => page.locator('.sheetrow').nth(1).locator('.sheetdot').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
      const withNote = await dots()
      if (!withNote.includes('rgb(255, 0, 0)')) problems.push(`agent-notes: the sheet list shows no red dot for a red rectangle: ${JSON.stringify(withNote)}`)
      // Pointing at the dots opens them out with their names; leaving closes them.
      await page.locator('.sheetrow').nth(1).locator('.sheetscopes').hover()
      const names = page.locator('.dotnames')
      if (await names.count() !== 1 || !(await names.innerText()).includes('Rectangle')) problems.push('agent-notes: pointing at a sheet row\'s dots did not show what they are')
      await page.waitForTimeout(250)
      problems.push(...await inspect(page))
      await page.mouse.move(800, 400)
      await page.waitForTimeout(100)
      if (await names.count() !== 0) problems.push('agent-notes: the dot names stayed open after the pointer left')
      await act('delete_markup', { id: boxNote.id })
      await page.waitForTimeout(200)
      const without = await dots()
      if (without.includes('rgb(255, 0, 0)')) problems.push('agent-notes: the red dot stayed in the sheet list after its rectangle was deleted')
    }
    await act('go_to_page', { page: 0 })
    await act('set_page_scale', { presetId: 'arch-1-8', pages: [0] })
    const sc = await act('create_scope', { label: 'EDGE-P', productType: 'panels' })
    if (typeof sc.scopeId !== 'string') return [...problems, `agent-notes: could not add a panels scope: ${JSON.stringify(sc).slice(0, 160)}`]
    const area = await act('create_markup', { kind: 'area', scopeId: sc.scopeId, rings: [[{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.5 }, { x: 0.2, y: 0.5 }]] })
    const set = await act('set_pattern_origin', { scopeId: sc.scopeId, markupId: area.id, mode: 'point', point: { x: 0.5, y: 0.35 } })
    if (set.error !== undefined) problems.push(`agent-notes: a pattern start on the area's edge was refused: ${set.error}`)
    const out = await act('set_pattern_origin', { scopeId: sc.scopeId, markupId: area.id, mode: 'point', point: { x: 0.1, y: 0.35 } })
    if (out.error === undefined) problems.push('agent-notes: a pattern start well outside the area was taken')
    await act('delete_markup', { id: area.id })
    await act('archive_scope', { scopeId: sc.scopeId })
    return problems
  }],
  ['bulk-delete', async (page) => {
    const problems = []
    await page.goto(view(FILE))
    await page.locator('.sheetrow, [data-page]').first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(1500)
    const act = (name, params) => page.evaluate(([a, b]) => window.__sweepAgent(null, 'invoke_ui_action', { action: a, ...b }), [name, params ?? {}])
    await act('go_to_page', { page: 0 })
    const a = await act('create_scope', { label: 'BULK-A', scopeType: 'area' })
    const b = await act('create_scope', { label: 'BULK-B', scopeType: 'area' })
    if (typeof a.scopeId !== 'string' || typeof b.scopeId !== 'string') return [`bulk-delete: could not add scopes: ${JSON.stringify(a).slice(0, 120)}`]
    const sq = (x, y) => [[{ x, y }, { x: x + 0.05, y }, { x: x + 0.05, y: y + 0.05 }, { x, y: y + 0.05 }]]
    for (let i = 0; i < 6; i++) await act('create_markup', { kind: 'area', scopeId: a.scopeId, rings: sq(0.1 + i * 0.07, 0.2) })
    for (let i = 0; i < 3; i++) await act('create_markup', { kind: 'area', scopeId: b.scopeId, rings: sq(0.1 + i * 0.07, 0.4) })
    const count = async (f = {}) => (await act('list_markups', f)).count ?? -1
    const total = await count()
    await page.waitForTimeout(600)
    const root = page.locator('nav.crumbs button').first()
    if (await root.count() > 0) { await root.click(); await page.waitForTimeout(400) }
    const rowA = page.locator('.es-row', { hasText: 'BULK-A' }).first()
    if (await rowA.count() === 0) return ['bulk-delete: no BULK-A row in the scope list']
    // Right-click: a menu offering the delete, with the count.
    await rowA.click({ button: 'right' })
    await page.waitForTimeout(250)
    const item = page.getByRole('menuitem', { name: /Delete scope and 6 markups/ })
    if (await item.count() === 0) problems.push('bulk-delete: the row menu offers no "Delete scope and 6 markups"')
    problems.push(...await inspect(page))
    await page.screenshot({ path: join(out, `${shotPrefix}bulk-delete-row-menu.png`) })
    if (await item.count() > 0) {
      await item.click()
      const dlg = page.getByRole('alertdialog')
      if (await dlg.count() === 0) problems.push('bulk-delete: no confirm before deleting a scope')
      else {
        await page.waitForTimeout(250)
        problems.push(...await inspect(page))
        await page.screenshot({ path: join(out, `${shotPrefix}bulk-delete-confirm-scope.png`) })
        await dlg.getByRole('button', { name: 'Delete', exact: true }).click()
        await page.waitForTimeout(800)
        if (await count({ scopeId: a.scopeId }) !== 0) problems.push('bulk-delete: BULK-A still has markups after Delete')
        if (await page.locator('.es-row', { hasText: 'BULK-A' }).count() > 0) problems.push('bulk-delete: BULK-A is still listed after Delete')
        await page.screenshot({ path: join(out, `${shotPrefix}bulk-delete-scope-gone.png`) })
        await page.keyboard.press('Control+z')
        await page.waitForTimeout(900)
        if (await count({ scopeId: a.scopeId }) !== 6) problems.push(`bulk-delete: one Ctrl+Z brought back ${await count({ scopeId: a.scopeId })} of 6 markups`)
        if (await page.locator('.es-row', { hasText: 'BULK-A' }).count() === 0) problems.push('bulk-delete: Ctrl+Z did not put BULK-A back in the list')
      }
    }
    // Open a scope and press Delete: it asks; Escape keeps everything.
    const rowB = page.locator('.es-row', { hasText: 'BULK-B' }).first()
    if (await rowB.count() > 0) {
      await page.keyboard.press('Escape')
      await rowB.click()
      await page.waitForTimeout(500)
      await page.keyboard.press('Delete')
      await page.waitForTimeout(250)
      if (await page.getByRole('alertdialog').count() === 0) problems.push('bulk-delete: Delete in an open scope asked nothing')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(250)
      if (await page.getByRole('alertdialog').count() > 0) problems.push('bulk-delete: Escape did not close the confirm')
      if (await count({ scopeId: b.scopeId }) !== 3) problems.push('bulk-delete: Escape still deleted BULK-B')
      const back = page.locator('nav.crumbs button').first()
      if (await back.count() > 0) { await back.click(); await page.waitForTimeout(400) }
    }
    // Everything, from the file's menu.
    const menu = page.getByRole('button', { name: 'Sweep set menu' }).first()
    if (await menu.count() > 0) {
      await menu.click()
      await page.waitForTimeout(250)
      const all = page.getByRole('menuitem', { name: 'Delete all markups…' })
      if (await all.count() === 0) { problems.push('bulk-delete: the file menu has no "Delete all markups…"'); await page.keyboard.press('Escape') }
      else {
        await all.click()
        await page.waitForTimeout(250)
        problems.push(...await inspect(page))
        await page.screenshot({ path: join(out, `${shotPrefix}bulk-delete-confirm-all.png`) })
        await page.getByRole('alertdialog').getByRole('button', { name: 'Delete all' }).click()
        await page.waitForTimeout(900)
        if (await count() !== 0) problems.push(`bulk-delete: ${await count()} markups left after Delete all`)
        await page.keyboard.press('Control+z')
        await page.waitForTimeout(900)
        if (await count() !== total) problems.push(`bulk-delete: Ctrl+Z after Delete all brought back ${await count()} of ${total}`)
      }
    } else problems.push('bulk-delete: no file menu in the takeoff panel')
    // Agents: one call each.
    const refused = await act('delete_markups', {})
    if (refused.error === undefined) problems.push('bulk-delete: delete_markups with no filter should refuse')
    const some = await act('delete_markups', { scopeIds: [b.scopeId] })
    if (some.deleted !== 3) problems.push(`bulk-delete: delete_markups by scope deleted ${JSON.stringify(some).slice(0, 120)}`)
    await act('undo', {})
    const gone = await act('delete_scope', { scopeId: a.scopeId })
    if (gone.markupsDeleted !== 6) problems.push(`bulk-delete: delete_scope said ${JSON.stringify(gone).slice(0, 120)}`)
    const everything = await act('delete_markups', { all: true })
    if (typeof everything.deleted !== 'number' || everything.remaining !== 0) problems.push(`bulk-delete: delete_markups all left ${JSON.stringify(everything).slice(0, 160)}`)
    return problems
  }],
]

// ---------------------------------------------------------------- run --

let shotPrefix = ''

async function serve() {
  const vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort'], {
    cwd: desktop, stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('vite did not start in 60 s')), 60000)
    vite.stdout.on('data', (d) => { if (String(d).includes('ready')) { clearTimeout(t); res() } })
    vite.on('exit', (code) => rej(new Error(`vite exited ${code}`)))
  })
  return vite
}

async function pass(browser, theme, backdrop) {
  // The theme setting defaults to Match Windows, which follows prefers-color-scheme.
  // SWEEP_DSF=2 takes screenshots for a person to look at; the checks are the same.
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: theme, deviceScaleFactor: Number(process.env.SWEEP_DSF ?? 1) })
  // A control that is there clicks at once; waiting 30 s for one that is not only hides the failure.
  page.setDefaultTimeout(5000)
  // A page load is not a control: the first one waits for a cold vite to compile the whole app.
  page.setDefaultNavigationTimeout(60000)
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).split('\n')[0]))
  await page.addInitScript({ path: join(here, 'tauri-mock.js') })
  if (backdrop) {
    await page.addInitScript((mica) => {
      window.__sweepBackdrop = true
      // What DWM draws behind the transparent chrome.
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style')
        s.textContent = `html { background: ${mica} !important }`
        document.head.append(s)
      })
    }, MICA[theme])
  }
  await page.route('**/__sweep.pdf', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }))
  await page.route('**/__held.pdf', (r) => r.fulfill({ body: HELD_PDF, contentType: 'application/pdf' }))
  await page.route('**/__bluebeam.pdf', (r) => r.fulfill({ body: BLUEBEAM_PDF, contentType: 'application/pdf' }))
  shotPrefix = `${theme}-${backdrop ? 'mica-' : ''}`
  const failures = []
  for (const [name, step] of STEPS) {
    if (only !== null && !only.split(',').includes(name) && !['viewer', 'start'].includes(name)) continue
    const before = errors.length
    let own = []
    try {
      own = (await step(page)) ?? []
    } catch (e) {
      own = [`step failed: ${String(e.message ?? e).split('\n').slice(0, 3).join(' / ')}`]
    }
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(out, `${shotPrefix}${name}.png`) })
    const after = name.endsWith('menus') || name === 'every-menu' ? [] : await inspect(page)
    const all = [...own, ...after, ...errors.slice(before).map((e) => `uncaught: ${e}`)]
    // Whatever a failed step left open must not fail every step after it.
    if (all.length > 0) {
      for (const scrim of await page.locator('.menuscrim').all()) await scrim.click({ force: true }).catch(() => {})
      await page.keyboard.press('Escape')
      // A menu Escape could not close: a click outside closes every one of them.
      await page.mouse.click(page.viewportSize().width / 2, 60).catch(() => {})
    }
    console.log(`${all.length === 0 ? 'ok  ' : 'FAIL'} ${shotPrefix}${name}`)
    for (const p of [...new Set(all)]) console.log(`       ${p}`)
    failures.push(...all.map((p) => `${shotPrefix}${name}: ${p}`))
    if (all.length > 0 && !keepGoing && name === 'viewer') break
  }
  await page.close()
  return failures
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const vite = await serve()
let failures = []
try {
  const browser = await chromium.launch()
  for (const theme of ['dark', 'light']) {
    for (const backdrop of [false, true]) failures.push(...await pass(browser, theme, backdrop))
  }
  await browser.close()
} finally {
  vite.kill()
}
const unique = [...new Set(failures)]
writeFileSync(join(out, 'report.txt'), unique.length === 0 ? 'clean\n' : `${unique.join('\n')}\n`)
console.log(unique.length === 0
  ? `\nUI sweep clean. Screenshots: ${out}`
  : `\nUI sweep: ${unique.length} problem(s). Screenshots: ${out}`)
process.exit(unique.length === 0 ? 0 : 1)
