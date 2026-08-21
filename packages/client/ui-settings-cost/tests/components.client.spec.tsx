// @vitest-environment jsdom
/**
 * Section behavior over a scripted wire face: totals, usage and timeline chart
 * over the scope/granularity/dimension selectors, the refresh action, and the
 * manual price editor.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { CostUsageQuery } from '@deepseek-ai/dsh-cost/client'
import type { RpcResponse, SessionId, WorkspaceId } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { CostSection } from '../src/client/CostSection.tsx'
import type { CostSectionProps } from '../src/client/CostSection.tsx'
import { CostSettingsStore } from '../src/client/store.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t: CostSectionProps['t'] = key => (zh as Record<string, string>)[key] ?? key
const sid = (raw: string): SessionId => raw as SessionId
const wid = (raw: string): WorkspaceId => raw as WorkspaceId

let nextRpc = 0
function ok<T>(value: T): RpcResponse<T> {
  return { rpcId: ('r-' + String(nextRpc++)) as RpcResponse<T>['rpcId'], result: { ok: true, value } }
}
function fail<T>(message: string): RpcResponse<T> {
  return { rpcId: ('r-' + String(nextRpc++)) as RpcResponse<T>['rpcId'], result: { ok: false, error: { code: 'internal', message, details: {} } } }
}

const SUMMARY = {
  rows: [{
    key: 'deepseek-chat',
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    cacheReadTokens: 10_000,
    cacheWriteTokens: 20_000,
    calls: 3,
    costUsd: 1.2345,
    source: 'official' as const,
  }],
  buckets: [{
    start: 1_750_000_000_000,
    end: 1_750_086_400_000,
    groups: [{
      key: 'deepseek-chat',
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cacheReadTokens: 10_000,
      cacheWriteTokens: 20_000,
      calls: 3,
      costUsd: 1.2345,
    }],
    totals: {
      costUsd: 1.2345,
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cacheReadTokens: 10_000,
      cacheWriteTokens: 20_000,
      calls: 3,
    },
  }],
  totals: {
    costUsd: 1.2345,
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    cacheReadTokens: 10_000,
    cacheWriteTokens: 20_000,
    calls: 3,
  },
}

const PRICING = {
  fetchedAt: 1_700_000_000_000,
  sourceStatus: 'ok' as const,
  sourceError: null,
  defaults: { input: 15, output: 75, cacheRead: 5, cacheWrite: 10 },
  models: [
    {
      model: 'deepseek-chat',
      name: 'DeepSeek Chat',
      input: 0.27,
      output: 1.1,
      cacheRead: 0.07,
      cacheWrite: 0.27,
      source: 'official' as const,
      pricingSource: 'https://api-docs.deepseek.com/pricing',
    },
    {
      model: 'ghost',
      name: undefined,
      input: 15,
      output: 75,
      cacheRead: 5,
      cacheWrite: 10,
      source: 'default' as const,
    },
    {
      model: 'custom-model',
      input: 1,
      output: 2,
      cacheRead: 3,
      cacheWrite: 4,
      source: 'manual' as const,
    },
  ],
}

const NAMESPACE = {
  ns: 'cost',
  schema: {},
  value: { prices: {} },
  applies: 'live' as const,
  secrets: [],
  revision: 0,
}

/** The list feeds backing the global useSessions/useWorkspaces hooks. */
const SESSIONS: SessionListState = {
  ids: [sid('fx-alpha')],
  byId: {
    [sid('fx-alpha')]: {
      id: sid('fx-alpha'),
      displayTitle: 'fixture session',
      cwd: '/proj/fixture',
      running: false,
      blank: false,
      updatedAt: 1,
    },
  },
  current: sid('fx-alpha'),
  phase: 'ready',
  subagentsByParent: {},
  jobsBySession: {},
  currentAddress: undefined,
}

const WORKSPACES: WorkspaceListState = {
  items: [{
    workspaceId: wid('fx-ws'),
    path: '/proj/fixture',
    title: 'fixture',
    sessionIds: [sid('fx-alpha')],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }],
  archivedSessionIds: [],
  state: 'idle',
  phase: 'ready',
  error: null,
  baselinesReady: true,
  recentWorkspaceId: wid('fx-ws'),
}

interface Wire {
  cost: {
    summary: (payload: CostUsageQuery) => Promise<RpcResponse<typeof SUMMARY>>
    pricing: () => Promise<RpcResponse<typeof PRICING>>
    refresh: () => Promise<RpcResponse<typeof PRICING>>
  }
  settings: {
    describe: () => Promise<RpcResponse<{ writable: boolean; hasDocument: boolean; namespaces: typeof NAMESPACE[] }>>
    update: (payload: { ns: string; patch: object; expectedRevision?: number }) => Promise<RpcResponse<unknown>>
    mutate: (payload: { ns: string; ops: object[]; expectedRevision?: number }) => Promise<RpcResponse<unknown>>
  }
}

function api(overrides: Partial<Wire> = {}): { face: Wire; writes: { update: object[]; mutate: object[] } } {
  const writes: { update: object[]; mutate: object[] } = { update: [], mutate: [] }
  const face: Wire = {
    cost: {
      summary: _payload => Promise.resolve(ok(SUMMARY)),
      pricing: () => Promise.resolve(ok(PRICING)),
      refresh: () => Promise.resolve(ok(PRICING)),
    },
    settings: {
      describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [NAMESPACE] })),
      update: (payload) => {
        writes.update.push(payload)
        return Promise.resolve(ok(NAMESPACE))
      },
      mutate: (payload) => {
        writes.mutate.push(payload)
        return Promise.resolve(ok(NAMESPACE))
      },
    },
    ...overrides,
  }
  return { face, writes }
}

/** Global runtime hooks fed from the static list fixtures. */
function runtimeHooks(): Pick<CostSectionProps, 'close' | 'useSessions' | 'useWorkspaces'> {
  return {
    close: () => {},
    useSessions: select => select(SESSIONS),
    useWorkspaces: select => select(WORKSPACES),
  }
}

async function renderSection(face: Wire, store?: CostSettingsStore) {
  const controller = store ?? new CostSettingsStore(face as never)
  await controller.load()
  const view = render(
    <CostSection
      controller={controller}
      useSnapshot={bindSnapshotSelector(controller.store)}
      t={t}
      {...runtimeHooks()}
    />,
  )
  return { view, controller }
}

describe('CostSection', () => {
  it('renders the totals strip, usage table, timeline chart, and pricing table', async () => {
    const { face } = api()
    await renderSection(face as never)
    expect(screen.getByText('费用统计')).toBeDefined()
    expect(screen.getAllByText('$1.23').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('1.03M').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('1.00M').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('500K').length).toBeGreaterThanOrEqual(2)
    // Usage row + series column header + pricing rows repeat the model id.
    expect(screen.getAllByText('deepseek-chat').length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByText('官方').length).toBeGreaterThan(0)
    // The selectors and the series bucket.
    expect(screen.getByText('范围')).toBeDefined()
    expect(screen.getByText('全部')).toBeDefined()
    expect(screen.getByText('时间')).toBeDefined()
    expect(screen.getByText('天')).toBeDefined()
    expect(screen.getAllByText('分组').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('API')).toBeDefined()
    expect(screen.getAllByText('模型').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('用量时间线').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('合计')).toBeDefined()
    const chart = document.querySelector('[data-cost-timeline]')
    expect(chart).not.toBeNull()
    expect(chart?.querySelector('svg')).not.toBeNull()
    expect(chart?.querySelectorAll('.recharts-area-dot, .recharts-line-dot').length).toBeGreaterThan(0)
    expect(chart?.querySelector('.recharts-tooltip-wrapper')).not.toBeNull()
    expect(chart?.querySelector('table')).toBeNull()
    // Pricing rows with display names and source badges.
    expect(screen.getByText('DeepSeek Chat')).toBeDefined()
    expect(screen.getByText('ghost')).toBeDefined()
    expect(screen.getByText('默认')).toBeDefined()
    expect(screen.getByText('custom-model')).toBeDefined()
    expect(screen.getByText('自定义')).toBeDefined()
    expect(screen.getByText('刷新价格')).toBeDefined()
    expect(screen.getByText('添加自定义价格')).toBeDefined()
  })

  it('reloads the summary for the selected scope, granularity, and dimension', async () => {
    const sent: CostUsageQuery[] = []
    const { face } = api({
      cost: {
        summary: (payload) => {
          sent.push(payload)
          return Promise.resolve(ok(SUMMARY))
        },
        pricing: () => Promise.resolve(ok(PRICING)),
        refresh: () => Promise.resolve(ok(PRICING)),
      },
    })
    await renderSection(face as never)
    sent.length = 0
    await act(async () => {
      fireEvent.click(screen.getByText('工作区'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('周'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('API'))
    })
    // The workspace scope defaults to the current session's workspace.
    expect(sent[sent.length - 1]).toEqual({
      scope: 'workspace', workspacePath: '/proj/fixture', granularity: 'week', dimension: 'api', limit: 12,
    })
    // The workspace picker shows the workspace title.
    expect(screen.getAllByText('fixture').length).toBeGreaterThan(0)
  })

  it('switches the session scope to the current session', async () => {
    const sent: CostUsageQuery[] = []
    const { face } = api({
      cost: {
        summary: (payload) => {
          sent.push(payload)
          return Promise.resolve(ok(SUMMARY))
        },
        pricing: () => Promise.resolve(ok(PRICING)),
        refresh: () => Promise.resolve(ok(PRICING)),
      },
    })
    await renderSection(face as never)
    sent.length = 0
    await act(async () => {
      fireEvent.click(screen.getByText('会话'))
    })
    expect(sent).toEqual([{
      scope: 'session', sessionId: sid('fx-alpha'), granularity: 'day', dimension: 'model', limit: 30,
    }])
    expect(screen.getByRole('button', { name: '工作区: fixture' })).toBeDefined()
    expect(screen.getByRole('button', { name: '会话: fixture session' })).toBeDefined()
    expect(screen.getAllByText('fixture session').length).toBeGreaterThan(0)
  })

  it('shows the scope empty state when no workspace exists', async () => {
    const { face } = api()
    const hooks: Pick<CostSectionProps, 'close' | 'useSessions' | 'useWorkspaces'> = {
      close: () => {},
      useSessions: select => select({ ...SESSIONS, byId: {}, current: undefined, ids: [] }),
      useWorkspaces: select => select({ ...WORKSPACES, items: [] }),
    }
    const controller = new CostSettingsStore(face as never)
    await controller.load()
    render(
      <CostSection
        controller={controller}
        useSnapshot={bindSnapshotSelector(controller.store)}
        t={t}
        close={hooks.close}
        useSessions={hooks.useSessions}
        useWorkspaces={hooks.useWorkspaces}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByText('工作区'))
    })
    expect(screen.getByText('没有可统计的工作区 — 请先注册一个工作区目录。')).toBeDefined()
  })

  it('shows the load failure with a retry path', async () => {
    const { face } = api({
      cost: {
        summary: () => Promise.resolve(fail('no summary')),
        pricing: () => Promise.resolve(ok(PRICING)),
        refresh: () => Promise.resolve(ok(PRICING)),
      },
    })
    const store = new CostSettingsStore(face as never)
    await store.load()
    const { view } = await renderSection(face as never, store)
    expect(screen.getByText('加载费用页面失败: no summary')).toBeDefined()
    fireEvent.click(screen.getByText('重试'))
    expect(view).toBeDefined()
  })

  it('refreshes the catalog through the host', async () => {
    const { face } = api()
    const refresh = vi.fn(() => Promise.resolve(ok(PRICING)))
    face.cost.refresh = refresh
    const { view } = await renderSection(face as never)
    await act(async () => {
      fireEvent.click(screen.getByText('刷新价格'))
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(view).toBeDefined()
  })

  it('adds a manual override through the settings write path', async () => {
    const { face, writes } = api()
    await renderSection(face as never)
    fireEvent.click(screen.getByText('添加自定义价格'))
    const dialog = screen.getByRole('dialog', { name: '自定义价格' })
    fireEvent.change(within(dialog).getByLabelText('模型 ID'), { target: { value: 'brand-new' } })
    fireEvent.change(within(dialog).getByLabelText('输入 $/1M'), { target: { value: '1' } })
    fireEvent.change(within(dialog).getByLabelText('输出 $/1M'), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText('缓存读 $/1M'), { target: { value: '3' } })
    fireEvent.change(within(dialog).getByLabelText('缓存写 $/1M'), { target: { value: '4' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByText('保存'))
    })
    expect(writes.update).toEqual([{
      ns: 'cost',
      patch: { prices: { 'brand-new': { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } } },
      expectedRevision: 0,
    }])
  })

  it('edits an existing row with its current values prefilled', async () => {
    const { face, writes } = api()
    await renderSection(face as never)
    const customRow = screen.getByText('custom-model').closest('tr')
    expect(customRow).not.toBeNull()
    fireEvent.click(within(customRow as HTMLElement).getByText('编辑'))
    const dialog = screen.getByRole('dialog', { name: '自定义价格' })
    expect((within(dialog).getByLabelText('输入 $/1M') as HTMLInputElement).value).toBe('1')
    fireEvent.change(within(dialog).getByLabelText('输入 $/1M'), { target: { value: '7' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByText('保存'))
    })
    expect(writes.update).toEqual([{
      ns: 'cost',
      patch: { prices: { 'custom-model': { input: 7, output: 2, cacheRead: 3, cacheWrite: 4 } } },
      expectedRevision: 0,
    }])
  })

  it('removes a manual override through the mutate path', async () => {
    const { face, writes } = api()
    await renderSection(face as never)
    const customRow = screen.getByText('custom-model').closest('tr')
    expect(customRow).not.toBeNull()
    await act(async () => {
      fireEvent.click(within(customRow as HTMLElement).getByText('重置'))
    })
    expect(writes.mutate).toEqual([{
      ns: 'cost',
      ops: [{ op: 'unset', path: ['prices', 'custom-model'] }],
      expectedRevision: 0,
    }])
  })

  it('validates the editor fields before writing', async () => {
    const { face, writes } = api()
    await renderSection(face as never)
    fireEvent.click(screen.getByText('添加自定义价格'))
    const dialog = screen.getByRole('dialog', { name: '自定义价格' })
    await act(async () => {
      fireEvent.click(within(dialog).getByText('保存'))
    })
    expect(screen.getByText('请输入模型 ID。')).toBeDefined()
    fireEvent.change(within(dialog).getByLabelText('模型 ID'), { target: { value: 'deepseek-chat' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByText('保存'))
    })
    expect(screen.getByText('该模型已有价格行。')).toBeDefined()
    fireEvent.change(within(dialog).getByLabelText('模型 ID'), { target: { value: 'other' } })
    fireEvent.change(within(dialog).getByLabelText('输入 $/1M'), { target: { value: '-1' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByText('保存'))
    })
    expect(screen.getByText('请为每一项填写非负价格。')).toBeDefined()
    expect(writes.update).toEqual([])
  })

  it('hides the write controls when the settings provider is read-only', async () => {
    const { face } = api({
      settings: {
        describe: () => Promise.resolve(ok({ writable: false, hasDocument: false, namespaces: [NAMESPACE] })),
        update: () => Promise.resolve(fail('unused')),
        mutate: () => Promise.resolve(fail('unused')),
      },
    })
    await renderSection(face as never)
    expect(screen.queryByText('添加自定义价格')).toBeNull()
    expect(screen.queryByText('编辑')).toBeNull()
    expect(screen.getByText('当前部署的设置文档为只读。')).toBeDefined()
  })

  it('reports a refresh failure inline', async () => {
    const { face } = api({
      cost: {
        summary: () => Promise.resolve(ok(SUMMARY)),
        pricing: () => Promise.resolve(ok(PRICING)),
        refresh: () => Promise.resolve(fail('catalog down')),
      },
    })
    await renderSection(face as never)
    await act(async () => {
      fireEvent.click(screen.getByText('刷新价格'))
    })
    await waitFor(() => expect(screen.getByText('catalog down')).toBeDefined())
  })
})
