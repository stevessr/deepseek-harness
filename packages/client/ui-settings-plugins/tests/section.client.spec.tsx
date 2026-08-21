// @vitest-environment jsdom
/**
 * What the section and its cards show: the empty line when no plugin
 * contributed one, a card that renders nothing while its namespace is
 * unavailable, and the save footer that decides when staged edits are written.
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { AgentLoopCard } from '../src/client/AgentLoopCard.tsx'
import type { AgentLoopCardProps } from '../src/client/AgentLoopCard.tsx'
import { BashCard } from '../src/client/BashCard.tsx'
import type { BashCardProps } from '../src/client/BashCard.tsx'
import { ConfigurablePluginsTab } from '../src/client/ConfigurablePluginsTab.tsx'
import type { ConfigurablePluginsTabProps } from '../src/client/ConfigurablePluginsTab.tsx'
import { RetryCard } from '../src/client/RetryCard.tsx'
import type { RetryCardProps } from '../src/client/RetryCard.tsx'
import { PluginsSettingsSection } from '../src/client/PluginsSettingsSection.tsx'
import type { PluginsSettingsSectionProps, PluginsSettingsTabEntry } from '../src/client/PluginsSettingsSection.tsx'
import { WebSearchCard } from '../src/client/WebSearchCard.tsx'
import type { WebSearchCardProps } from '../src/client/WebSearchCard.tsx'
import { McpOAuthCard } from '../src/client/McpOAuthCard.tsx'
import type { McpOAuthCardProps } from '../src/client/McpOAuthCard.tsx'
import { McpOAuthBanner } from '../src/client/McpOAuthBanner.tsx'
import type { McpOAuthBannerProps } from '../src/client/McpOAuthBanner.tsx'
import type { AgentLoopCardState } from '../src/client/agent-loop-card-controller.ts'
import type { BashCardState } from '../src/client/bash-card-controller.ts'
import type { CardFieldState, CardShell } from '../src/client/card-form.ts'
import type { ConfigurablePluginsTabState } from '../src/client/tab-store.ts'
import type { RetryCardState } from '../src/client/retry-card-controller.ts'
import type { McpOAuthCardState } from '../src/client/mcp-oauth-card-controller.ts'
import type { WebSearchCardState } from '../src/client/web-search-card-controller.ts'
import { McpSettingsSection } from '../src/client/McpSettingsSection.tsx'
import type { McpSettingsSectionProps } from '../src/client/McpSettingsSection.tsx'
import type { McpSettingsState } from '../src/client/mcp-settings-controller.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

/** A settled form: nothing staged, everything served. */
const settled: CardShell = {
  available: true,
  writable: true,
  dirty: false,
  invalid: false,
  saving: false,
  failed: false,
}

/** One control's state, defaulting to an inherited value. */
function field(text: string, rest: Partial<CardFieldState> = {}): CardFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

function renderSection(rows: readonly PluginsSettingsTabEntry[]) {
  const props = {
    t,
    useTabs: (selector: (value: readonly PluginsSettingsTabEntry[]) => unknown) => selector(rows),
    renderSlot: (_name: string, _owner: unknown, options: { only?: string }) => (
      <span>{options.only}</span>
    ),
  } as unknown as PluginsSettingsSectionProps
  render(<PluginsSettingsSection {...props} />)
}

/**
 * Render the tab over the namespaces it was told to dispatch, with `cards`
 * standing in for the slot ledger: a key it names renders that text, and one
 * it does not renders nothing, exactly as an unclaimed key does.
 */
function renderConfigurable(namespaces: string[], cards: Record<string, string> = {}, loaded = true) {
  const store = createSnapshotStore<ConfigurablePluginsTabState>({ loaded, namespaces })
  const props = {
    t,
    useConfigurablePlugins: bindSnapshotSelector(store),
    renderSlot: (_name: string, _owner: object, opts?: { entryKey?: string }) => {
      const card = opts?.entryKey === undefined ? undefined : cards[opts.entryKey]
      return card === undefined ? null : <li>{card}</li>
    },
  } as unknown as ConfigurablePluginsTabProps
  render(<ConfigurablePluginsTab {...props} />)
}

function renderBash(state: Partial<BashCardState> = {}) {
  const store = createSnapshotStore<BashCardState>({
    ...settled,
    timeoutMs: field('60000'),
    maxOutputBytes: field('64000'),
    defaultShell: field('bash'),
    shellPaths: field(''),
    shellSelection: true,
    ...state,
  })
  const actions = cardActions()
  const props = { ...actions, t, useBashCard: bindSnapshotSelector(store) } as unknown as BashCardProps
  render(<BashCard {...props} />)
  return actions
}

function renderRetry(state: Partial<RetryCardState> = {}) {
  const store = createSnapshotStore<RetryCardState>({
    ...settled,
    mode: field('normal'),
    maxRetries: field('2'),
    retryableCodes: field('SERVER, TIMEOUT'),
    initialDelayMs: field('500'),
    maxDelayMs: field('10000'),
    jitterRatio: field('0.1'),
    ...state,
  })
  const actions = cardActions()
  const props = { ...actions, t, useRetryCard: bindSnapshotSelector(store) } as unknown as RetryCardProps
  render(<RetryCard {...props} />)
  return { actions, store }
}

describe('PluginsSettingsSection', () => {
  it('says so when no plugin contributed a tab', () => {
    renderSection([])

    expect(screen.getByText(en.empty)).toBeTruthy()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('defaults to the first ordered tab and mounts another only after selection', () => {
    renderSection([
      { id: 'configurable', order: 0, label: en.configurableTab },
      { id: 'all', order: 10, label: 'Plugin list' },
    ])

    const configurable = screen.getByRole('tab', { name: en.configurableTab })
    const all = screen.getByRole('tab', { name: 'Plugin list' })
    expect(configurable.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('configurable')).toBeTruthy()
    expect(screen.queryByText('all')).toBeNull()

    fireEvent.click(all)
    expect(all.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('all')).toBeTruthy()
    expect(screen.getByText('configurable').closest('[role="tabpanel"]')).toHaveProperty('hidden', true)

    fireEvent.click(configurable)
    expect(configurable.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('all').closest('[role="tabpanel"]')).toHaveProperty('hidden', true)
  })

  it('leads with its own heading and intro', () => {
    renderSection([{ id: 'configurable', order: 0, label: en.configurableTab }])

    expect(screen.getByRole('heading', { name: en.title })).toBeTruthy()
    expect(screen.getByText(en.intro)).toBeTruthy()
  })

  it('moves focus and selection with standard horizontal tab keys', () => {
    renderSection([
      { id: 'configurable', order: 0, label: en.configurableTab },
      { id: 'all', order: 10, label: 'Plugin list' },
      { id: 'diagnostics', order: 20, label: 'Diagnostics' },
    ])

    const configurable = screen.getByRole('tab', { name: en.configurableTab })
    const all = screen.getByRole('tab', { name: 'Plugin list' })
    const diagnostics = screen.getByRole('tab', { name: 'Diagnostics' })
    expect(configurable.getAttribute('tabindex')).toBe('0')
    expect(all.getAttribute('tabindex')).toBe('-1')

    configurable.focus()
    fireEvent.keyDown(configurable, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(all)
    expect(all.getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(all, { key: 'End' })
    expect(document.activeElement).toBe(diagnostics)
    fireEvent.keyDown(diagnostics, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(configurable)
    fireEvent.keyDown(configurable, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(diagnostics)
    fireEvent.keyDown(diagnostics, { key: 'Home' })
    expect(document.activeElement).toBe(configurable)

    fireEvent.keyDown(configurable, { key: 'Escape' })
    expect(document.activeElement).toBe(configurable)
    expect(configurable.getAttribute('aria-selected')).toBe('true')
  })
})

describe('ConfigurablePluginsTab', () => {
  it('says so when no plugin contributed a card', () => {
    renderConfigurable([], { bash: 'shell' })

    expect(screen.getByText(en.empty)).toBeTruthy()
    expect(screen.queryByText('shell')).toBeNull()
  })

  it('withholds the empty line until the Host has answered once', () => {
    // An unanswered read is not the statement that this deployment configures
    // no plugin; saying it anyway would flash a wrong answer on every open.
    renderConfigurable([], { bash: 'shell' }, false)

    expect(screen.queryByText(en.empty)).toBeNull()
  })

  it('dispatches one card per namespace, keyed by it', () => {
    renderConfigurable(['bash', 'agent-loop'], { bash: 'shell', 'agent-loop': 'loop' })

    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual(['shell', 'loop'])
    expect(screen.queryByText(en.empty)).toBeNull()
  })
})

describe('RetryCard', () => {
  it('renders policy mode as a choice and stages the selected variant', () => {
    const { actions } = renderRetry()
    fireEvent.click(screen.getByText(en.retryTitle))

    const mode = screen.getByRole('button', { name: en.retryMode })
    expect(mode.textContent).toContain(en.retryModeNormal)
    expect(screen.getByLabelText(en.retryMaxRetries)).toBeTruthy()
    expect(screen.getByLabelText(en.retryableCodes)).toBeTruthy()

    fireEvent.click(mode)
    fireEvent.click(screen.getByRole('menuitem', { name: en.retryModeAlways }))

    expect(actions.edit).toHaveBeenCalledWith('mode', 'always')
  })

  it('shows only the fields supported by the always variant', () => {
    renderRetry({ mode: field('always') })
    fireEvent.click(screen.getByText(en.retryTitle))

    expect(screen.getByRole('button', { name: en.retryMode })).toBeTruthy()
    expect(screen.queryByLabelText(en.retryMaxRetries)).toBeNull()
    expect(screen.queryByLabelText(en.retryableCodes)).toBeNull()
    expect(screen.getByLabelText(en.retryInitialDelay)).toBeTruthy()
    expect(screen.getByLabelText(en.retryMaxDelay)).toBeTruthy()
    expect(screen.getByLabelText(en.retryJitter)).toBeTruthy()
  })
})

describe('McpSettingsSection', () => {
  it('renders an empty custom MCP page and stages a transport choice', () => {
    const state: McpSettingsState = {
      available: true,
      writable: true,
      dirty: false,
      invalid: false,
      saving: false,
      failed: false,
      servers: [],
    }
    const store = createSnapshotStore(state)
    const add = vi.fn()
    const props = {
      t,
      useMcpSettings: bindSnapshotSelector(store),
      add,
      edit: vi.fn(),
      remove: vi.fn(),
      save: vi.fn(),
      discard: vi.fn(),
    } as unknown as McpSettingsSectionProps
    render(<McpSettingsSection {...props} />)

    expect(screen.getByRole('heading', { name: en.mcpTitle })).toBeTruthy()
    expect(screen.getByText(en.mcpEmpty)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.mcpAddHttp }))
    expect(add).toHaveBeenCalledWith('streamable-http')
  })

  it('switches between configuration and management subtabs', () => {
    const settingsStore = createSnapshotStore<McpSettingsState>({
      available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false, servers: [],
    })
    const oauthStore = createSnapshotStore<McpOAuthCardState>({ loading: false, unavailable: false, servers: [] })
    const props = {
      t,
      useMcpSettings: bindSnapshotSelector(settingsStore),
      useMcpOAuthCard: bindSnapshotSelector(oauthStore),
      add: vi.fn(), edit: vi.fn(), remove: vi.fn(), save: vi.fn(), discard: vi.fn(),
      refresh: vi.fn(), reconnect: vi.fn(), login: vi.fn(), logout: vi.fn(), setToolEnabled: vi.fn(),
    } as unknown as McpSettingsSectionProps
    render(<McpSettingsSection {...props} />)

    expect(screen.getByText(en.mcpEmpty)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: en.mcpManagementTab }))
    expect(screen.getByText(en.mcpOAuthTitle)).toBeTruthy()
    expect(screen.getByText(en.mcpOAuthNoServers)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: en.mcpConfigTab }))
    expect(screen.getByText(en.mcpEmpty)).toBeTruthy()
  })

  it('does not expose OAuth client overrides on an HTTP server', () => {
    const store = createSnapshotStore<McpSettingsState>({
      available: true,
      writable: true,
      dirty: false,
      invalid: false,
      saving: false,
      failed: false,
      servers: [{
        transport: 'streamable-http',
        serverName: 'remote',
        url: 'https://mcp.example.test',
        headers: {},
        toolCallTimeoutMs: 60_000,
        failOnStartupError: false,
        reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
      }],
    })
    const edit = vi.fn()
    const props = {
      t,
      useMcpSettings: bindSnapshotSelector(store),
      add: vi.fn(),
      edit,
      remove: vi.fn(),
      save: vi.fn(),
      discard: vi.fn(),
    } as unknown as McpSettingsSectionProps
    render(<McpSettingsSection {...props} />)

    expect(screen.queryByText('Set OAuth 2.0 client overrides')).toBeNull()
    expect(screen.queryByText('OAuth 2.0 is detected automatically after the server requests authentication.')).toBeNull()
    const transport = screen.getByRole('button', { name: en.mcpTransport })
    expect(transport.textContent).toContain(en.mcpHttp)
    fireEvent.click(transport)
    fireEvent.click(screen.getByRole('menuitem', { name: en.mcpStdio }))
    expect(edit).toHaveBeenCalledWith(0, expect.objectContaining({ transport: 'stdio' }))
  })
})

describe('BashCard', () => {
  it('renders nothing while its namespace is unavailable', () => {
    const { container } = render(<div />)
    renderBash({ available: false })

    expect(container.textContent).toBe('')
    expect(screen.queryByText(en.bashTitle)).toBeNull()
  })

  it('shows the plugin and reveals its fields only once expanded', () => {
    renderBash()
    expect(screen.getByText(en.bashTitle)).toBeTruthy()
    expect(screen.queryByLabelText(en.bashTimeoutMs)).toBeNull()

    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByLabelText(en.bashTimeoutMs)).toBeTruthy()
    expect(screen.getByLabelText(en.bashMaxOutputBytes)).toBeTruthy()
    expect(screen.getByLabelText(en.bashDefaultShell)).toBeTruthy()
    expect(screen.getByLabelText(en.bashShellPaths)).toBeTruthy()
  })

  it('edits a custom path and its completion grammar together', () => {
    const value = JSON.stringify([{ path: '/opt/bin/my-shell', syntax: 'posix' }])
    const actions = renderBash({ shellPaths: field(value) })
    fireEvent.click(screen.getByText(en.bashTitle))

    fireEvent.change(screen.getByDisplayValue('/opt/bin/my-shell'), { target: { value: '/opt/bin/my-shell-2' } })
    expect(actions.edit).toHaveBeenCalledWith('shellPaths', JSON.stringify([{ path: '/opt/bin/my-shell-2', syntax: 'posix' }]))
  })

  it('uses the page-style menu for a custom path grammar', () => {
    const value = JSON.stringify([{ path: '/opt/bin/my-shell', syntax: 'posix' }])
    const actions = renderBash({ shellPaths: field(value) })
    fireEvent.click(screen.getByText(en.bashTitle))

    fireEvent.click(screen.getByRole('button', { name: '/opt/bin/my-shell syntax' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'bash' }))

    expect(actions.edit).toHaveBeenCalledWith('shellPaths', JSON.stringify([{ path: '/opt/bin/my-shell', syntax: 'bash' }]))
  })

  it('hides POSIX shell controls for providers without shell selection', () => {
    renderBash({ shellSelection: false })
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.queryByLabelText(en.bashDefaultShell)).toBeNull()
    expect(screen.queryByLabelText(en.bashShellPaths)).toBeNull()
  })

  it('stages an edit instead of writing it', () => {
    const actions = renderBash()
    fireEvent.click(screen.getByText(en.bashTitle))

    fireEvent.change(screen.getByLabelText(en.bashTimeoutMs), { target: { value: '9000' } })

    expect(actions.edit).toHaveBeenCalledWith('timeoutMs', '9000')
    expect(actions.save).not.toHaveBeenCalled()
  })

  it('offers the reset for an overridden field only', () => {
    const actions = renderBash({ timeoutMs: field('9000', { overridden: true }) })
    fireEvent.click(screen.getByText(en.bashTitle))

    // One badge and one reset: the output cap is still inherited.
    expect(screen.getAllByText(en.overridden)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: en.reset }))

    expect(actions.resetField).toHaveBeenCalledWith('timeoutMs')
  })

  it('addresses each of its two fields separately', () => {
    const actions = renderBash({ maxOutputBytes: field('64000', { overridden: true }) })
    fireEvent.click(screen.getByText(en.bashTitle))

    fireEvent.change(screen.getByLabelText(en.bashMaxOutputBytes), { target: { value: '1024' } })
    fireEvent.click(screen.getByRole('button', { name: en.reset }))

    expect(actions.edit).toHaveBeenCalledWith('maxOutputBytes', '1024')
    expect(actions.resetField).toHaveBeenCalledWith('maxOutputBytes')
  })

  it('keeps save and discard inert until something is staged', () => {
    renderBash()
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: en.discard })).toHaveProperty('disabled', true)
    expect(screen.queryByText(en.unsaved)).toBeNull()
  })

  it('writes the staged edits when saved, and drops them when discarded', () => {
    const actions = renderBash({ dirty: true, timeoutMs: field('9000', { overridden: true }) })
    fireEvent.click(screen.getByText(en.bashTitle))

    fireEvent.click(screen.getByRole('button', { name: en.save }))
    fireEvent.click(screen.getByRole('button', { name: en.discard }))

    expect(actions.save).toHaveBeenCalledOnce()
    expect(actions.discard).toHaveBeenCalledOnce()
  })

  it('marks a card holding unsaved edits, collapsed or not', () => {
    renderBash({ dirty: true })

    expect(screen.getByText(en.unsaved)).toBeTruthy()
  })

  it('blocks the save while a draft is invalid, and says why', () => {
    renderBash({ dirty: true, invalid: true, timeoutMs: field('soon', { invalid: true }) })
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: en.discard })).toHaveProperty('disabled', false)
    expect(screen.getByText(en.invalidNumber)).toBeTruthy()
  })

  it('reports a save in flight and refuses another', () => {
    renderBash({ dirty: true, saving: true })
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByRole('button', { name: en.saving })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: en.discard })).toHaveProperty('disabled', true)
  })

  it('reports a save the deployment did not accept', () => {
    renderBash({ dirty: true, failed: true })
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByText(en.saveFailed)).toBeTruthy()
  })

  it('says the document is read-only and disables its controls', () => {
    renderBash({ writable: false })
    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.getByRole('status')).toHaveProperty('textContent', en.readOnly)
    expect(screen.getByLabelText(en.bashTimeoutMs)).toHaveProperty('disabled', true)
  })

  it('collapses again on a second click', () => {
    renderBash()
    fireEvent.click(screen.getByText(en.bashTitle))
    expect(screen.getByLabelText(en.bashTimeoutMs)).toBeTruthy()

    fireEvent.click(screen.getByText(en.bashTitle))

    expect(screen.queryByLabelText(en.bashTimeoutMs)).toBeNull()
  })
})

describe('McpOAuthCard', () => {
  it('shows a refreshable management panel before background discovery finds a server', () => {
    const store = createSnapshotStore<McpOAuthCardState>({ loading: false, unavailable: false, servers: [] })
    const refresh = vi.fn()
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
      refresh,
      reconnect: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      setToolEnabled: vi.fn(),
    } as unknown as McpOAuthCardProps
    render(<McpOAuthCard {...props} />)
    expect(screen.getByText(en.mcpOAuthTitle)).toBeTruthy()
    expect(screen.getByText(en.mcpOAuthNoServers)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.mcpOAuthRefresh }))
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('logs in or out, opens authorization, reconnects, and manages synchronized tools', () => {
    const store = createSnapshotStore<McpOAuthCardState>({
      loading: false,
      unavailable: false,
      servers: [{
        serverName: 'remote',
        oauth: true,
        connected: false,
        authorized: false,
        authorizationUrl: 'https://auth.example/start?state=callback-state',
        tools: [{ name: 'mcp__remote__search', description: 'Search the remote service', enabled: true }],
      }],
    })
    const reconnect = vi.fn()
    const login = vi.fn()
    const logout = vi.fn()
    const setToolEnabled = vi.fn()
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
      refresh: vi.fn(),
      reconnect,
      login,
      logout,
      setToolEnabled,
    } as unknown as McpOAuthCardProps
    render(<McpOAuthCard {...props} />)
    fireEvent.click(screen.getByRole('button', { name: en.mcpOAuthOpenAuthorization }))
    expect(open).toHaveBeenCalledWith('https://auth.example/start?state=callback-state', '_blank', 'noopener,noreferrer')
    expect(screen.getByRole('button', { name: en.mcpOAuthCopyAuthorization })).toBeTruthy()
    expect(screen.queryByLabelText(/authorization code/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.mcpOAuthLogin }))
    expect(login).toHaveBeenCalledWith('remote')
    fireEvent.click(screen.getByText(en.mcpOAuthTools))
    fireEvent.click(screen.getByLabelText(`${en.mcpOAuthToolEnabled} mcp__remote__search`))
    expect(setToolEnabled).toHaveBeenCalledWith('remote', 'mcp__remote__search', false)
    act(() => {
      store.set({
        loading: false,
        unavailable: false,
        servers: [{
          serverName: 'remote',
          oauth: true,
          connected: true,
          authorized: true,
          tools: [{ name: 'mcp__remote__search', description: 'Search the remote service', enabled: true }],
        }],
      })
    })
    fireEvent.click(screen.getByRole('button', { name: en.mcpOAuthLogout }))
    expect(logout).toHaveBeenCalledWith('remote')
    open.mockRestore()
  })

  it('shows connected standard MCP status with reconnect and tool controls only', () => {
    const store = createSnapshotStore<McpOAuthCardState>({
      loading: false,
      unavailable: false,
      servers: [{
        serverName: 'stdio',
        oauth: false,
        connected: true,
        authorized: false,
        authorizationUrl: 'https://auth.example/should-not-show',
        tools: [{ name: 'mcp__stdio__search', description: 'Search', enabled: true }],
      }],
    })
    const reconnect = vi.fn()
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
      refresh: vi.fn(),
      reconnect,
      login: vi.fn(),
      logout: vi.fn(),
      setToolEnabled: vi.fn(),
    } as unknown as McpOAuthCardProps
    render(<McpOAuthCard {...props} />)

    expect(screen.getByText(en.mcpConnected)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.mcpOAuthLogin })).toBeNull()
    expect(screen.queryByRole('button', { name: en.mcpOAuthLogout })).toBeNull()
    expect(screen.queryByRole('button', { name: en.mcpOAuthOpenAuthorization })).toBeNull()
    expect(screen.queryByRole('button', { name: en.mcpOAuthCopyAuthorization })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.mcpOAuthReconnect }))
    expect(reconnect).toHaveBeenCalledWith('stdio')
  })
})

describe('McpOAuthBanner', () => {
  const pending = (serverName: string): McpOAuthCardState['servers'][number] => ({
    serverName,
    oauth: true,
    connected: false,
    authorized: false,
    authorizationUrl: `https://auth.example/start?server=${serverName}`,
    tools: [],
  })

  it('stays quiet while no server has a pending authorization URL', () => {
    const store = createSnapshotStore<McpOAuthCardState>({
      loading: false,
      unavailable: false,
      servers: [
        { serverName: 'authorized', oauth: true, connected: true, authorized: true, tools: [] },
        { serverName: 'waiting', oauth: true, connected: false, authorized: false, tools: [] },
        { serverName: 'non-oauth', oauth: false, connected: false, authorized: false, authorizationUrl: 'https://auth.example/non-oauth', tools: [] },
      ],
    })
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
    } as unknown as McpOAuthBannerProps
    render(<McpOAuthBanner {...props} />)
    expect(screen.queryByText(en.mcpOAuthBannerText.replace('{serverName}', 'waiting'))).toBeNull()
    expect(screen.queryByText(en.mcpOAuthBannerText.replace('{serverName}', 'non-oauth'))).toBeNull()
  })

  it('offers one authorize button per pending server and opens the authorization URL', () => {
    const store = createSnapshotStore<McpOAuthCardState>({
      loading: false,
      unavailable: false,
      servers: [pending('remote'), pending('second')],
    })
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
    } as unknown as McpOAuthBannerProps
    render(<McpOAuthBanner {...props} />)
    expect(screen.getAllByRole('button', { name: en.mcpOAuthOpenAuthorization })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: en.mcpOAuthOpenAuthorization })[1]!)
    expect(open).toHaveBeenCalledWith('https://auth.example/start?server=second', '_blank', 'noopener,noreferrer')
    open.mockRestore()
  })

  it('disappears once the server reports authorized', () => {
    const store = createSnapshotStore<McpOAuthCardState>({
      loading: false,
      unavailable: false,
      servers: [pending('remote')],
    })
    const props = {
      t,
      useMcpOAuthCard: bindSnapshotSelector(store),
    } as unknown as McpOAuthBannerProps
    render(<McpOAuthBanner {...props} />)
    expect(screen.getByRole('button', { name: en.mcpOAuthOpenAuthorization })).toBeTruthy()

    act(() => {
      store.set({ loading: false, unavailable: false, servers: [{ ...pending('remote'), authorized: true }] })
    })

    expect(screen.queryByRole('button', { name: en.mcpOAuthOpenAuthorization })).toBeNull()
  })
})

describe('AgentLoopCard', () => {
  it('stages and saves the only field it owns', () => {
    const store = createSnapshotStore<AgentLoopCardState>({
      ...settled,
      dirty: true,
      maxParallelToolCalls: field('10'),
    })
    const actions = cardActions()
    const props = {
      ...actions,
      t,
      useAgentLoopCard: bindSnapshotSelector(store),
    } as unknown as AgentLoopCardProps
    render(<AgentLoopCard {...props} />)

    fireEvent.click(screen.getByText(en.agentLoopTitle))
    fireEvent.change(screen.getByLabelText(en.agentLoopMaxParallel), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: en.save }))

    expect(actions.edit).toHaveBeenCalledWith('maxParallelToolCalls', '2')
    expect(actions.save).toHaveBeenCalledOnce()
  })

  it('stages a reset for the field it owns', () => {
    const store = createSnapshotStore<AgentLoopCardState>({
      ...settled,
      maxParallelToolCalls: field('2', { overridden: true }),
    })
    const actions = cardActions()
    const props = {
      ...actions,
      t,
      useAgentLoopCard: bindSnapshotSelector(store),
    } as unknown as AgentLoopCardProps
    render(<AgentLoopCard {...props} />)

    fireEvent.click(screen.getByText(en.agentLoopTitle))
    fireEvent.click(screen.getByRole('button', { name: en.reset }))

    expect(actions.resetField).toHaveBeenCalledWith('maxParallelToolCalls')
  })
})

describe('WebSearchCard', () => {
  function renderWebSearch(state: Partial<WebSearchCardState> = {}) {
    const store = createSnapshotStore<WebSearchCardState>({
      ...settled,
      baseURL: field(''),
      maxUses: field('5'),
      apiKey: field(''),
      apiKeyConfigured: false,
      apiKeyWritable: true,
      ...state,
    })
    const actions = cardActions()
    const props = { ...actions, t, useWebSearchCard: bindSnapshotSelector(store) } as unknown as WebSearchCardProps
    render(<WebSearchCard {...props} />)
    return actions
  }

  it('reports whether a key is configured without ever showing one', () => {
    renderWebSearch({ apiKeyConfigured: true })
    fireEvent.click(screen.getByText(en.webSearchTitle))

    expect(screen.getByText(en.webSearchApiKeySet)).toBeTruthy()
    expect(screen.getByLabelText(en.webSearchApiKey)).toHaveProperty('type', 'password')
  })

  it('keeps the key control usable while the settings document is read-only', () => {
    const actions = renderWebSearch({ writable: false })
    fireEvent.click(screen.getByText(en.webSearchTitle))

    const key = screen.getByLabelText(en.webSearchApiKey)
    expect(key).toHaveProperty('disabled', false)
    expect(screen.getByLabelText(en.webSearchBaseUrl)).toHaveProperty('disabled', true)

    fireEvent.change(key, { target: { value: 'ds-secret' } })

    expect(actions.edit).toHaveBeenCalledWith('apiKey', 'ds-secret')
  })

  it('disables the key control when the reference itself is not writable', () => {
    // A key coming from the process environment: the settings document is
    // writable, the credential is not.
    renderWebSearch({ apiKeyConfigured: true, apiKeyWritable: false })
    fireEvent.click(screen.getByText(en.webSearchTitle))

    expect(screen.getByLabelText(en.webSearchApiKey)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.webSearchBaseUrl)).toHaveProperty('disabled', false)
  })

  it('stages the endpoint, the search budget, and their resets', () => {
    const actions = renderWebSearch({
      baseURL: field('https://search.test/v1', { overridden: true }),
      maxUses: field('3', { overridden: true }),
    })
    fireEvent.click(screen.getByText(en.webSearchTitle))

    fireEvent.change(screen.getByLabelText(en.webSearchBaseUrl), { target: { value: 'https://other.test' } })
    fireEvent.change(screen.getByLabelText(en.webSearchMaxUses), { target: { value: '4' } })
    const resets = screen.getAllByRole('button', { name: en.reset })
    expect(resets).toHaveLength(2)
    for (const reset of resets) fireEvent.click(reset)

    expect(actions.edit.mock.calls).toEqual([
      ['baseURL', 'https://other.test'],
      ['maxUses', '4'],
    ])
    expect(actions.resetField.mock.calls).toEqual([['baseURL'], ['maxUses']])
  })
})
