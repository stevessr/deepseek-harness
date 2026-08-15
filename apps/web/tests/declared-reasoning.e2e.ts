// Web e2e scenario: a hand-declared model's `reasoningEfforts` reaches the
// composer's model dropdown and settings flyouts — the levels a settings
// profile declares are exactly what the UI offers, and picking one records it
// with the Agent default.
// Zero model calls: declaring, describing, and switching are settings/llm
// traffic only, so there is no fixture and a stray stream would fail loud.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Browser, Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { ZH_BROWSER_LOCALE, connectFreshWorkspaceZh, saveFailureShot } from './support.ts'

/** Starts the shipped default on this scenario's declared reasoning model. */
const OVERLAY = fileURLToPath(new URL('./declared-reasoning.overlay.yml', import.meta.url))
const SNAPSHOT_DIR = fileURLToPath(new URL('./snapshots/declared-reasoning', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('./snapshots/declared-reasoning/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()

/** Assert that a fixed settings card stays wholly inside the rendered viewport. */
async function expectFlyoutWithinViewport(page: Page, flyout: Locator): Promise<void> {
  const box = await flyout.boundingBox()
  const viewport = page.viewportSize()
  if (box === null || viewport === null) throw new Error('settings flyout has no viewport layout box')
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
}

describe.skipIf(MODE === 'record')('web e2e: declared reasoning efforts reach the composer', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    // The whole reasoning offer is the profile: key = selectable level, value
    // = the wire spelling dispatch would send (`max: ultra` renames; the
    // valueless `off` means "supported, send nothing"). The route sets no
    // deployment default, so the expanded picker leads with the provider-default entry.
    await scaffold.ctx.settings.update(settingsNamespace('llm-pi-ai'), {
      providers: {
        'acme-gateway': {
          displayName: 'Acme Gateway',
          api: 'openai-completions',
          baseURL: 'https://gateway.acme.example/v1',
          models: [{
            id: 'acme-think',
            name: 'Acme Think',
            reasoningEfforts: { off: null, high: 'high', max: 'ultra' },
          }],
        },
      },
    })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.baseUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('shows declared effort on the trigger and records slider and flyout choices', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-declared-reasoning'))
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    await trigger.waitFor({ timeout: 15_000 })
    await expect.poll(async () => trigger.textContent(), { timeout: 10_000 }).toBe('Acme Think · Default')
    await trigger.click()

    // Declared levels, nothing else: provider-default, Off, High, and Max
    // are the slider's only stops. The route declares no deployment default.
    const slider = page.getByRole('slider', { name: '快捷调整推理强度' })
    await expect.poll(async () => slider.getAttribute('min'), { timeout: 10_000 }).toBe('0')
    await expect.poll(async () => slider.getAttribute('max'), { timeout: 10_000 }).toBe('3')
    await expect.poll(async () => slider.getAttribute('aria-valuetext'), { timeout: 10_000 }).toBe('Default')
    const snapshot = await captureStableAria(page, '[role="menu"]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)

    // Keyboard moves the focused range through its declared stops; Enter
    // commits the final position without closing after an intermediate stop.
    await slider.press('ArrowRight')
    await slider.press('ArrowRight')
    await expect.poll(async () => slider.getAttribute('aria-valuetext'), { timeout: 10_000 }).toBe('High')
    await slider.press('Enter')
    await expect.poll(
      async () => readFile(join(scaffold.harnessHome, 'settings.yaml'), 'utf8'),
      { timeout: 10_000 },
    ).toContain('reasoningEffort: high')
    await expect.poll(() => trigger.getAttribute('aria-label'), { timeout: 10_000 })
      .toBe('选择模型，当前 Acme Think，推理等级 High')
    await expect.poll(async () => trigger.textContent(), { timeout: 10_000 }).toBe('Acme Think · High')

    // A narrow viewport forces the context-menu cards to choose the available
    // side and vertical position instead of extending beyond the rendered UI.
    await page.setViewportSize({ width: 760, height: 520 })

    // More settings opens context-menu-style cards. Provider and its hovered
    // model list sit outside the primary card; effort exposes the same levels.
    await trigger.click()
    await page.getByRole('menuitem', { name: /更多设置/ }).click()
    const primaryMenu = page.getByRole('menu', { name: '提供方、模型与推理等级' })
    const providerRow = primaryMenu.getByRole('menuitem', { name: /提供方与模型/ })
    await providerRow.hover()
    const providerFlyout = page.getByRole('menu', { name: '提供方', exact: true })
    await expect.poll(async () => providerFlyout.isVisible(), { timeout: 10_000 }).toBe(true)
    await expectFlyoutWithinViewport(page, providerFlyout)
    await providerFlyout.getByRole('menuitem', { name: /Acme Gateway/ }).hover()
    const modelFlyout = page.getByRole('menu', { name: 'Acme Gateway 的模型' })
    await expect.poll(
      async () => modelFlyout.getByRole('menuitemradio', { name: 'Acme Think' }).isVisible(),
      { timeout: 10_000 },
    ).toBe(true)
    await expectFlyoutWithinViewport(page, modelFlyout)

    const effortRow = primaryMenu.getByRole('menuitem', { name: /推理强度/ })
    await effortRow.hover()
    const effortFlyout = page.getByRole('menu', { name: '推理强度' })
    const settingsLevels = effortFlyout.getByRole('menuitemradio')
    await expect.poll(async () => settingsLevels.allTextContents(), { timeout: 10_000 })
      .toEqual(['Default', 'Off', 'High', 'Max'])
    await expectFlyoutWithinViewport(page, effortFlyout)
    await settingsLevels.filter({ hasText: 'Max' }).click()
    await expect.poll(
      async () => readFile(join(scaffold.harnessHome, 'settings.yaml'), 'utf8'),
      { timeout: 10_000 },
    ).toContain('reasoningEffort: max')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('keeps its snapshot inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})
