// Keyless assembled-browser coverage for a real shell-bang execution. The
// shipped composition resolves the configured shell, appends its profile to
// the durable command lifecycle, and replays the same profile in the row.
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./snapshots/shell-bang-command', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('./snapshots/shell-bang-command/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()
const COMMAND = '!printf SHELL_BANG_OK'

describe('web e2e: shell-bang command profile', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  const events: SessionEvent[] = []

  beforeAll(async () => {
    scaffold = await launchWebScaffold()
    scaffold.ctx.on('session/event', (_session, event: SessionEvent) => { events.push(event) })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.baseUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('executes through the shipped composition and renders the durable profile', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-shell-bang-command'))
    const eventStart = events.length
    const input = page.locator('textarea').first()
    await input.fill(COMMAND)
    await input.press('Enter')

    const resultRow = page.locator('[data-variant="others"]').filter({ hasText: 'SHELL_BANG_OK' })
    await expect.poll(() => resultRow.count(), { timeout: 15_000 }).toBe(1)
    expect(await page.getByText('shell · bash', { exact: true }).count()).toBe(1)
    const commandEvents = events.slice(eventStart)
    expect(commandEvents.find(event => event.type === 'command/run')).toMatchObject({
      type: 'command/run',
      data: {
        name: 'shell',
        args: ' printf SHELL_BANG_OK',
        shellProfile: { id: 'bash', path: 'bash', syntax: 'bash' },
      },
    })
    expect(commandEvents.filter(event => event.type === 'user/message').map(event => event.type)).toEqual([])
    expect(commandEvents.filter(event => event.type === 'request/header').map(event => event.type)).toEqual([])

    const snapshot = await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
  }, 60_000)

  it('replays the persisted profile after a browser reload', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-shell-bang-command-reload'))
    const warningStart = tripwire.warnings.length
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })

    await expect.poll(() => page.getByText('shell · bash', { exact: true }).count(), { timeout: 15_000 }).toBe(1)
    await expect.poll(() => page.locator('[data-variant="others"]').filter({ hasText: 'SHELL_BANG_OK' }).count(), {
      timeout: 10_000,
    }).toBe(1)
    const persisted = scaffold.ctx.sessions.list()[0]?.events ?? []
    expect(persisted.filter(event => event.type === 'command/run' || event.type === 'command/done')
      .map(event => event.type)).toEqual(['command/run', 'command/done'])
    expect(persisted.find(event => event.type === 'command/run')).toMatchObject({
      type: 'command/run',
      data: { shellProfile: { id: 'bash', path: 'bash', syntax: 'bash' } },
    })
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings.slice(warningStart)).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  }, 90_000)
})
