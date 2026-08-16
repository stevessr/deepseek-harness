// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ComponentProps } from 'react'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.tsx'
import { zh } from '../src/client/locales.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'

// The seat's key domain is model ∪ common; the stub mirrors the real lookup
// chain: package dictionary, then common vocabulary, then the key.
const t: ComponentProps<typeof ModelSelect>['t'] = (key, params) => {
  const template = (zh as Record<string, string>)[key]
    ?? (commonZh as Record<string, string>)[key]
    ?? key
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

const reasoning = {
  efforts: [
    { id: 'off', name: 'Off' },
    { id: 'high', name: 'High' },
    { id: 'max', name: 'Max', description: 'Largest budget' },
  ],
  defaultEffort: 'high',
}

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    routable: true,
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      tiers: { fast: 'deepseek-v4-flash', ultrafast: 'deepseek-v4-flash' },
      models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning }],
    }],
    failures: [],
    status: 'ready',
    error: null,
    ...overrides,
  }
}

afterEach(cleanup)

describe('ModelSelect reasoning effort', () => {
  it('shows the current effort in the composer and submits a dragged slider value', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state())
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ current: selection }))
      return true
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', {
      name: '选择模型，当前 DeepSeek-V4-Flash，推理等级 High',
    })
    expect(trigger.textContent).toBe('DeepSeek-V4-Flash · High')
    fireEvent.click(trigger)
    expect(screen.getAllByRole('menuitemradio', { name: /DeepSeek-V4-Flash/ }).length).toBeGreaterThan(0)
    const effortBar = screen.getByRole('group', { name: '推理强度' })
    const slider = within(effortBar).getByRole('slider', { name: '快捷调整推理强度' })
    expect(slider.getAttribute('aria-valuetext')).toBe('High')
    expect(slider.getAttribute('max')).toBe('2')

    fireEvent.change(slider, { target: { value: '2' } })
    fireEvent.pointerUp(slider)
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        reasoningEffort: 'max',
      })
      expect(trigger.getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4-Flash，推理等级 Max')
      expect(trigger.textContent).toBe('DeepSeek-V4-Flash · Max')
    })
  })

  it('opens provider/model and effort cards beside more settings on hover', () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state({
      groups: [
        state().groups[0]!,
        { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
      ],
    }))
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={vi.fn().mockResolvedValue(true)}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /更多设置/ }))

    const providerRow = screen.getByRole('menuitem', { name: /提供方与模型/ })
    expect(providerRow).toBeTruthy()
    fireEvent.mouseEnter(providerRow.parentElement as HTMLElement)
    const providerFlyout = screen.getByRole('menu', { name: '提供方' })
    const openAi = within(providerFlyout).getByRole('menuitem', { name: /OpenAI/ })
    fireEvent.mouseEnter(openAi)
    const modelFlyout = screen.getByRole('menu', { name: 'OpenAI 的模型' })
    expect(within(modelFlyout).getByRole('menuitemradio', { name: 'GPT-5' })).toBeTruthy()

    const effortRow = screen.getByRole('menuitem', { name: /推理强度/ })
    fireEvent.mouseEnter(effortRow.parentElement as HTMLElement)
    const effortFlyout = screen.getByRole('menu', { name: '推理强度' })
    expect(within(effortFlyout).getAllByRole('menuitemradio')).toHaveLength(3)
    expect(within(effortFlyout).getByRole('menuitemradio', { name: /MaxLargest budget/ })).toBeTruthy()
  })

  it('anchors a provider model card to the hovered provider row', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state({
      groups: [
        state().groups[0]!,
        { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
      ],
    }))
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={vi.fn().mockResolvedValue(true)}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /更多设置/ }))
    const providerRow = screen.getByRole('menuitem', { name: /提供方与模型/ })
    fireEvent.mouseEnter(providerRow.parentElement as HTMLElement)
    const providerFlyout = screen.getByRole('menu', { name: '提供方' })
    const openAi = within(providerFlyout).getByRole('menuitem', { name: /OpenAI/ })
    vi.spyOn(openAi, 'getBoundingClientRect').mockReturnValue({
      bottom: 284,
      height: 44,
      left: 100,
      right: 332,
      toJSON: () => ({}),
      top: 240,
      width: 232,
      x: 100,
      y: 240,
    })

    fireEvent.mouseEnter(openAi)
    const modelFlyout = await screen.findByRole('menu', { name: 'OpenAI 的模型' })
    await waitFor(() => { expect(modelFlyout.style.top).toBe('240px') })
  })

  it('shows provider speed tiers and submits their resolved model id', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state({
      groups: [{
        id: 'deepseek-official',
        name: 'DeepSeek',
        tiers: { fast: 'deepseek-v4-pro' },
        models: [
          { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
          { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
        ],
      }],
    }))
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ current: selection }))
      return true
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^快 ·/ }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-pro',
      })
    })
  })


  it('shows model service tiers in More Settings and submits the selected tier', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>(state({
      current: { provider: 'deepseek-official', model: 'deepseek-v4-flash', serviceTier: 'standard' },
      groups: [{
        id: 'deepseek-official',
        name: 'DeepSeek',
        models: [{
          id: 'deepseek-v4-flash',
          name: 'DeepSeek-V4-Flash',
          serviceTiers: {
            tiers: [
              { id: 'standard', name: 'Standard' },
              { id: 'fast', name: 'Fast', description: 'Lower latency' },
            ],
            defaultTier: 'standard',
          },
        }],
      }],
    }))
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set(state({ current: selection }))
      return true
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /更多设置/ }))
    const tierRow = screen.getByRole('menuitem', { name: /服务等级/ })
    expect(tierRow.textContent).toContain('标准')
    fireEvent.mouseEnter(tierRow.parentElement as HTMLElement)
    const tierFlyout = screen.getByRole('menu', { name: '服务等级' })
    expect(within(tierFlyout).getByRole('menuitemradio', { name: /快Lower latency/ })).toBeTruthy()
    fireEvent.click(within(tierFlyout).getByRole('menuitemradio', { name: /快Lower latency/ }))
    await waitFor(() => {
      expect(select).toHaveBeenCalledWith({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        serviceTier: 'fast',
      })
    })
  })

  it('offers provider default only when the adapter does not configure a model default', () => {
    const directory = createSnapshotStore(state({
      groups: [{
        id: 'provider',
        name: 'Provider',
        models: [{
          id: 'model',
          name: 'Model',
          reasoning: { efforts: [{ id: 'standard', name: 'Standard' }] },
        }],
      }],
      current: { provider: 'provider', model: 'model' },
    }))
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={vi.fn().mockResolvedValue(true)}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', {
      name: '选择模型，当前 Model，推理等级 Default',
    }))
    const slider = screen.getByRole('slider', { name: '快捷调整推理强度' })
    expect(slider.getAttribute('aria-valuetext')).toBe('Default')
    expect(slider.getAttribute('max')).toBe('1')
    expect(screen.queryByRole('menuitemradio', { name: 'Standard' })).toBeNull()
  })

  it('filters providers and models in more settings', () => {
    const directory = createSnapshotStore(state({
      groups: [
        state().groups[0]!,
        {
          id: 'openai',
          name: 'OpenAI',
          models: [{ id: 'gpt-5', name: 'GPT-5', description: 'General purpose' }],
        },
      ],
    }))
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={vi.fn().mockResolvedValue(true)}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /更多设置/ }))
    const providerRow = screen.getByRole('menuitem', { name: /提供方与模型/ })
    fireEvent.mouseEnter(providerRow.parentElement as HTMLElement)
    const search = screen.getByRole('searchbox', { name: '搜索提供方或模型' })
    fireEvent.change(search, { target: { value: 'gpt-5' } })
    const providerFlyout = screen.getByRole('menu', { name: '提供方' })
    fireEvent.mouseEnter(within(providerFlyout).getByRole('menuitem', { name: /OpenAI/ }))
    expect(within(screen.getByRole('menu', { name: 'OpenAI 的模型' }))
      .getByRole('menuitemradio', { name: 'GPT-5General purpose' })).toBeTruthy()

    fireEvent.change(search, { target: { value: 'OpenAI' } })
    fireEvent.mouseEnter(within(providerFlyout).getByRole('menuitem', { name: /OpenAI/ }))
    expect(within(screen.getByRole('menu', { name: 'OpenAI 的模型' }))
      .getByRole('menuitemradio', { name: 'GPT-5General purpose' })).toBeTruthy()
  })

  it('prompts for a selection when the current model is no longer advertised', () => {
    const directory = createSnapshotStore(state({
      current: { provider: 'deepseek-official', model: 'removed-model' },
    }))
    const select = vi.fn().mockResolvedValue(true)
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    const trigger = screen.getByRole('button', { name: '选择模型' })
    expect(trigger.textContent).toContain('选择模型')
    fireEvent.click(trigger)
    expect(screen.queryByRole('group', { name: /推理/ })).toBeNull()
    expect(screen.queryByText('removed-model')).toBeNull()
    expect(screen.getByRole('menuitemradio', { name: '标准 · DeepSeek-V4-Flash' })).toBeTruthy()
  })

  it('announces a rejected selection as a transient toast and keeps the in-menu strip for loads', async () => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const directory = createSnapshotStore<ModelDirectoryState>(state({ groups }))
    const select = vi.fn(async () => {
      directory.set(state({ groups, status: 'error', error: 'model-unavailable: session already contains images' }))
      return false
    })
    render(<ModelSelect
      locked={false}
      available
      directory={directory}
      load={vi.fn()}
      select={select}
      t={t}
    />)

    fireEvent.click(screen.getByRole('button', { name: /选择模型|当前/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /DeepSeek-V4-Pro/ }))
    const toast = await screen.findByRole('alert')
    expect(toast.textContent).toContain('模型操作失败：model-unavailable: session already contains images')
    // The selection failure does not render the in-menu load strip (no Retry).
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('renders no Agent-bound control for an addressed subagent session', () => {
    const load = vi.fn()
    render(<ModelSelect
      locked={false}
      available={false}
      directory={createSnapshotStore(state())}
      load={load}
      select={vi.fn().mockResolvedValue(false)}
      t={t}
    />)

    expect(screen.queryByRole('button')).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })
})
