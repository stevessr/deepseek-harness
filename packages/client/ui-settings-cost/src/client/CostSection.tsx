/**
 * Cost settings section: whole-user spend totals, the per-group usage table
 * over the 全部/工作区/会话 scope and the api/模型 dimension selectors, the
 * day/week/month usage time series, and the models.dev price table with a
 * refresh action and a manual price editor. Every mutation writes through
 * the wire; the page re-renders from pushed invalidations or the post-apply
 * reload.
 */

import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  CostSummary, CostUsageDimension, CostUsageGranularity,
  CostUsageScope, PriceSource, PricingProfile, PricingRow,
} from '@deepseek-ai/dsh-cost/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { Button, IconPlusOutline16, Input, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { Area, AreaChart, CartesianGrid, Line, Tooltip, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import {
  CostSettingsStore, DEFAULT_COST_SELECTION, formatBucketLabel, formatTokens, formatUsd, totalInputTokens,
  type CostUsageSelection,
} from './store.ts'
import type { CostSettingsState } from './store.ts'
import type { en } from './locales.ts'
import styles from './CostSection.module.css'

/** Section copy function type shared by every sub-renderer. */
export type CostT = (key: keyof typeof en) => string

/** Injected dependencies of {@link CostSection} (slot inject). */
export interface CostSectionInjected {
  /** The page store (loaded on mount, refreshed on pushed invalidations). */
  controller: CostSettingsStore
  /** uSES subscription hook bound to the store. */
  useSnapshot: SnapshotSelectorHook<CostSettingsState>
}

/** Props delivered by the slot outlet through the four framework shares. */
export type CostSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.cost'>
  & InjectFace<CostSectionInjected>

/** One labeled figure in the summary strip. */
function StatCell({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className={styles['statCell']}>
      <span className={styles['statLabel']}>{label}</span>
      <span className={styles['statValue']}>{value}</span>
    </div>
  )
}

/** Localized price-source badge. */
function SourceBadge({ source, t }: { source: PriceSource; t: CostT }): ReactNode {
  const label = source === 'manual' ? t('sourceManual')
    : source === 'official' ? t('sourceOfficial')
      : source === 'estimated' ? t('sourceEstimated')
        : t('sourceDefault')
  return <span className={styles['badge']}>{label}</span>
}

/** The catalog display name with the pricing key as its caption. */
function ModelCell({ row }: { row: PricingRow }): ReactNode {
  const named = row.name !== undefined && row.name !== ''
  return (
    <span className={styles['modelCell']}>
      <span>{named ? row.name : row.model}</span>
      {named && <span className={styles['modelId']}>{row.model}</span>}
    </span>
  )
}

/** One selectable option of a segmented selector. */
interface SegmentOption {
  value: string
  label: string
}

/** One labeled segmented selector row. */
function SegmentedRow({ label, options, value, onSelect }: {
  label: string
  options: readonly SegmentOption[]
  value: string
  onSelect: (value: string) => void
}): ReactNode {
  return (
    <div className={styles['selectorRow']}>
      <span className={styles['selectorLabel']}>{label}</span>
      <div className={styles['segmented']} role="group" aria-label={label}>
        {options.map(option => (
          <Button
            key={option.value}
            size="sm"
            variant={option.value === value ? 'primary' : 'ghost'}
            aria-pressed={option.value === value}
            onClick={() => { if (option.value !== value) onSelect(option.value) }}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** One labeled dropdown picker over menu entries. */
function Picker({ kind, label, items, selectedId, onSelect, t }: {
  kind: 'workspace' | 'session'
  label: string
  items: readonly { id: string; label: string }[]
  selectedId: string | undefined
  onSelect: (id: string) => void
  t: CostT
}): ReactNode {
  const [open, setOpen] = useState(false)
  const selected = items.find(item => item.id === selectedId)
  return (
    <div className={styles['selectorRow']} data-cost-picker={kind}>
      <span className={styles['selectorLabel']}>{label}</span>
      <Menu
        open={open}
        align="start"
        className={styles['pickerMenu'] ?? ''}
        anchor={(
          <Button
            size="sm"
            variant="ghost"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`${label}: ${selected?.label ?? t('pickerEmpty')}`}
            onClick={() => { setOpen(previous => !previous) }}
          >
            {selected?.label ?? t('pickerEmpty')}
          </Button>
        )}
        items={items.map(item => ({ id: item.id, label: item.label }))}
        selectedId={selectedId}
        onSelect={(id) => { setOpen(false); onSelect(id) }}
        onClose={() => { setOpen(false) }}
      />
    </div>
  )
}

/** Resolve the workspace/session target of one selection from the list defaults. */
function resolveSelection(
  selection: CostUsageSelection,
  defaultWorkspacePath: string | undefined,
  defaultSessionId: SessionId | undefined,
): CostUsageSelection | null {
  if (selection.scope === 'all') return selection
  if (selection.scope === 'workspace') {
    const workspacePath = selection.workspacePath ?? defaultWorkspacePath
    return workspacePath === undefined ? null : { ...selection, workspacePath }
  }
  const hasExplicitSessionContext = selection.sessionId !== undefined || selection.workspacePath !== undefined
  const sessionId = selection.sessionId ?? (hasExplicitSessionContext ? undefined : defaultSessionId)
  if (sessionId === undefined) return null
  const workspacePath = selection.workspacePath
    ?? (selection.sessionId === undefined ? defaultWorkspacePath : undefined)
  return workspacePath === undefined ? { ...selection, sessionId } : { ...selection, sessionId, workspacePath }
}

const CHART_WIDTH = 720
const CHART_HEIGHT = 280
const SERIES_COLOR_COUNT = 4
const SERIES_COLORS = [
  'var(--dsw-alias-state-business-primary)',
  'var(--dsw-alias-state-success-primary)',
  'var(--dsw-alias-state-warn-primary)',
  'var(--dsw-alias-state-error-primary)',
] as const

type UsageRecord = {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
}

/** Token volume plotted for a usage record, including all input-side classes. */
function usageVolume(usage: UsageRecord): number {
  return totalInputTokens(usage) + usage.outputTokens
}

/** X coordinate for a chronological point in the chart. */
/** Keep date labels legible by showing no more than six x-axis ticks. */
function chartTickIndexes(count: number): readonly number[] {
  if (count <= 6) return Array.from({ length: count }, (_, index) => index)
  const step = Math.ceil((count - 1) / 5)
  const indexes = [0]
  for (let index = step; index < count - 1; index += step) indexes.push(index)
  indexes.push(count - 1)
  return [...new Set(indexes)]
}

interface TimelinePoint {
  label: string
  total: number
  totalCost: number
  [key: string]: number | string
}

interface TimelineSeries {
  key: string
  dataKey: string
  costKey: string
  color: (typeof SERIES_COLORS)[number]
  colorIndex: number
}

function isTimelinePoint(value: unknown): value is TimelinePoint {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.label === 'string'
    && typeof candidate.total === 'number'
    && typeof candidate.totalCost === 'number'
}

function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Render themed interactive tooltip content for one chronological bucket. */
function TimelineTooltip(props: TooltipContentProps & {
  series: readonly TimelineSeries[]
  t: CostT
}): ReactNode {
  if (!props.active || props.payload.length === 0) return null
  const rawPoint: unknown = props.payload[0]?.payload
  if (!isTimelinePoint(rawPoint)) return null
  const entries = props.payload.flatMap((item) => {
    const dataKey = typeof item.dataKey === 'string' ? item.dataKey : undefined
    if (dataKey === 'total') {
      return [{ label: props.t('seriesTotal'), value: rawPoint.total, cost: rawPoint.totalCost, color: SERIES_COLORS[0] }]
    }
    const entry = props.series.find(candidate => candidate.dataKey === dataKey)
    if (entry === undefined) return []
    return [{
      label: entry.key,
      value: numberValue(item.value),
      cost: numberValue(rawPoint[entry.costKey]),
      color: entry.color,
    }]
  })
  return (
    <div className={styles['chartTooltip']} role="status">
      <strong className={styles['chartTooltipTitle']}>{String(props.label ?? rawPoint.label)}</strong>
      <ul className={styles['chartTooltipList']}>
        {entries.map(entry => (
          <li className={styles['chartTooltipItem']} key={entry.label}>
            <span className={styles['chartTooltipName']}>
              <span className={styles['chartTooltipSwatch']} style={{ background: entry.color }} aria-hidden="true" />
              {entry.label}
            </span>
            <span className={styles['chartTooltipValue']}>
              {formatTokens(entry.value)} · {formatUsd(entry.cost)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Usage timeline rendered as a soft monotone curve and interactive tooltip. */
function UsageTimelineChart({ summary, granularity, t }: {
  summary: CostSummary
  granularity: CostUsageGranularity
  t: CostT
}): ReactNode {
  const buckets = [...summary.buckets].reverse()
  const labels = buckets.map(bucket => formatBucketLabel(bucket.start, bucket.end, granularity))
  const series: TimelineSeries[] = summary.rows.map((row, seriesIndex) => ({
    key: row.key,
    dataKey: `series-${String(seriesIndex)}`,
    costKey: `series-${String(seriesIndex)}-cost`,
    color: SERIES_COLORS[seriesIndex % SERIES_COLOR_COUNT] ?? SERIES_COLORS[0],
    colorIndex: seriesIndex % SERIES_COLOR_COUNT,
  }))
  const data: TimelinePoint[] = buckets.map((bucket, bucketIndex) => {
    const point: TimelinePoint = {
      label: labels[bucketIndex] ?? '',
      total: usageVolume(bucket.totals),
      totalCost: bucket.totals.costUsd,
    }
    for (const entry of series) {
      const group = bucket.groups.find(candidate => candidate.key === entry.key)
      point[entry.dataKey] = group === undefined ? 0 : usageVolume(group)
      point[entry.costKey] = group?.costUsd ?? 0
    }
    return point
  })
  const chartTotal = data.reduce((sum, point) => sum + point.total, 0)
  const chartCost = buckets.reduce((sum, bucket) => sum + bucket.totals.costUsd, 0)
  const tickIndexes = chartTickIndexes(buckets.length)
  const ticks = tickIndexes.map(index => labels[index] ?? '')
  const gradientId = `cost-area-${useId().replaceAll(':', '')}`

  return (
    <figure className={styles['seriesChart']} data-cost-timeline aria-label={t('seriesChartDescription')}>
      <figcaption className={styles['chartCaption']}>
        <span>{t('seriesChartDescription')}</span>
        <strong>{formatTokens(chartTotal)} · {formatUsd(chartCost)}</strong>
      </figcaption>
      <div className={styles['chartFrame']}>
        <AreaChart
          width={CHART_WIDTH}
          height={CHART_HEIGHT}
          data={data}
          margin={{ top: 18, right: 16, left: 12, bottom: 24 }}
        >
          <title>{t('seriesTitle')}</title>
          <desc>{t('seriesChartDescription')}</desc>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--dsw-alias-state-business-primary)" stopOpacity={0.24} />
              <stop offset="95%" stopColor="var(--dsw-alias-state-business-primary)" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid className={styles['chartGrid']} stroke="var(--dsw-alias-border-l2)" strokeDasharray="4 4" vertical={false} />
          <XAxis
            dataKey="label"
            ticks={ticks}
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}
          />
          <YAxis
            width={44}
            domain={[0, 'dataMax']}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}
            tickFormatter={value => formatTokens(Number(value))}
          />
          <Tooltip
            cursor={{ stroke: 'var(--dsw-alias-border-l3)', strokeDasharray: '4 4' }}
            content={props => <TimelineTooltip {...props} series={series} t={t} />}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="total"
            name={t('seriesTotal')}
            stroke="var(--dsw-alias-state-business-primary)"
            strokeWidth={2}
            strokeLinecap="round"
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
          />
          {series.map(entry => (
            <Line
              key={entry.key}
              type="monotone"
              dataKey={entry.dataKey}
              name={entry.key}
              stroke={entry.color}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={{ r: 3, fill: 'var(--dsw-alias-bg-layer-3)', stroke: entry.color, strokeWidth: 2 }}
              activeDot={{ r: 5, fill: 'var(--dsw-alias-bg-layer-3)', stroke: entry.color, strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </div>
      <div className={styles['chartLegend']} role="list">
        <span className={styles['legendItem']} role="listitem">
          <span className={styles['totalSwatch']} aria-hidden="true" />
          {t('seriesTotal')}
        </span>
        {series.map(entry => (
          <span className={styles['legendItem']} role="listitem" key={entry.key}>
            <span className={`${styles['seriesSwatch']} ${styles[`seriesSwatch${entry.colorIndex}`]}`} aria-hidden="true" />
            {entry.key}
          </span>
        ))}
      </div>
    </figure>
  )
}

/** Manual price editor state held as strings until the save validates them. */
interface EditorDraft {
  modelId: string
  input: string
  output: string
  cacheRead: string
  cacheWrite: string
}

/** Parse one price field; empty or negative or non-numeric text is invalid. */
function parsePrice(text: string): number | null {
  if (text.trim() === '') return null
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? value : null
}

interface PriceEditorModalProps {
  /** Editing target; undefined opens the add flow. */
  model: string | undefined
  /** Current rows (duplicate check for the add flow and edit prefill). */
  rows: readonly PricingRow[]
  /** Fallback defaults for the add-flow prefill. */
  defaults: PricingProfile
  /** Write in flight (save disabled). */
  pending: boolean
  t: CostT
  onClose: () => void
  onSave: (model: string, profile: PricingProfile) => Promise<string | undefined>
}

/** The modal editing one manual override (add or edit). */
function PriceEditorModal(props: PriceEditorModalProps): ReactNode {
  const { model, rows, defaults, pending, t, onClose, onSave } = props
  const row = model === undefined ? undefined : rows.find(candidate => candidate.model === model)
  const [draft, setDraft] = useState<EditorDraft>(() => ({
    modelId: model ?? '',
    input: String(row?.input ?? defaults.input),
    output: String(row?.output ?? defaults.output),
    cacheRead: String(row?.cacheRead ?? defaults.cacheRead),
    cacheWrite: String(row?.cacheWrite ?? defaults.cacheWrite),
  }))
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const [validation, setValidation] = useState<string | undefined>(undefined)

  const patch = (field: keyof EditorDraft, value: string): void => {
    setDraft(previous => ({ ...previous, [field]: value }))
    setValidation(undefined)
  }

  const save = (): void => {
    const modelId = draft.modelId.trim()
    if (modelId === '') {
      setValidation(t('invalidModelId'))
      return
    }
    if (model === undefined && rows.some(candidate => candidate.model === modelId)) {
      setValidation(t('duplicateModel'))
      return
    }
    const input = parsePrice(draft.input)
    const output = parsePrice(draft.output)
    const cacheRead = parsePrice(draft.cacheRead)
    const cacheWrite = parsePrice(draft.cacheWrite)
    if (input === null || output === null || cacheRead === null || cacheWrite === null) {
      setValidation(t('invalidPrice'))
      return
    }
    void onSave(modelId, { input, output, cacheRead, cacheWrite }).then((failureText) => {
      if (failureText === undefined) {
        onClose()
        return
      }
      setFailure(failureText)
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('editorTitle')}
      closeLabel={t('cancel')}
      description={t('editorDescription')}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={pending} onClick={save}>{t('save')}</Button>
        </>
      )}
    >
      <div className={styles['editorGrid']}>
        {model === undefined && (
          <label className={styles['editorField']}>
            <span className={styles['editorLabel']}>{t('modelId')}</span>
            <Input
              className={styles['editorInput'] ?? ''}
              value={draft.modelId}
              placeholder={t('modelIdPlaceholder')}
              onChange={(event) => { patch('modelId', event.target.value) }}
            />
          </label>
        )}
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceInput')}</span>
          <Input className={styles['editorInput'] ?? ''} inputMode="decimal" value={draft.input} onChange={(event) => { patch('input', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceOutput')}</span>
          <Input className={styles['editorInput'] ?? ''} inputMode="decimal" value={draft.output} onChange={(event) => { patch('output', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceCacheRead')}</span>
          <Input className={styles['editorInput'] ?? ''} inputMode="decimal" value={draft.cacheRead} onChange={(event) => { patch('cacheRead', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceCacheWrite')}</span>
          <Input className={styles['editorInput'] ?? ''} inputMode="decimal" value={draft.cacheWrite} onChange={(event) => { patch('cacheWrite', event.target.value) }} />
        </label>
      </div>
      {validation !== undefined && <p className={styles['error']}>{validation}</p>}
      {failure !== undefined && <p className={styles['error']}>{failure}</p>}
    </Modal>
  )
}

/**
 * Render the Cost section content column.
 * @param props - slot-delivered injected dependencies and the runtime share.
 * @returns the section, or null while the shell has not injected yet.
 */
export function CostSection(props: CostSectionProps): ReactNode {
  const { controller, useSnapshot, t } = props
  if (controller === undefined || useSnapshot === undefined || t === undefined) return null
  return <Loaded injected={{ controller, useSnapshot }} runtime={props} t={t} />
}

interface SessionPickerItem {
  id: SessionId
  label: string
  workspacePath?: string
}

function Loaded({ injected, runtime, t }: { injected: CostSectionInjected; runtime: CostSectionProps; t: CostT }): ReactNode {
  const { controller } = injected
  const state = injected.useSnapshot(snapshot => snapshot)
  useEffect(() => {
    if (state.status === 'idle') void controller.load()
  }, [controller, state.status])
  const useSessions = runtime.useSessions
  const useWorkspaces = runtime.useWorkspaces
  const sessions: SessionListState | undefined = useSessions === undefined ? undefined : useSessions(s => s)
  const workspaces: WorkspaceListState | undefined = useWorkspaces === undefined ? undefined : useWorkspaces(s => s)
  const [selection, setSelection] = useState<CostUsageSelection>(() => controller.store.getSnapshot().query ?? DEFAULT_COST_SELECTION)
  const [editingModel, setEditingModel] = useState<string | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  const [writeFailure, setWriteFailure] = useState<string | undefined>(undefined)
  const [savedNotice, setSavedNotice] = useState(false)
  const [savePending, setSavePending] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)

  if (state.status === 'error') {
    /* v8 ignore next -- an error status always carries text; the fallback satisfies the nullable type */
    const errorText = state.error ?? ''
    return (
      <div className={styles['section']}>
        <p className={styles['error']}>{t('loadFailed') + ': ' + errorText}</p>
        <Button onClick={() => { void controller.load() }}>{t('retry')}</Button>
      </div>
    )
  }

  const summary = state.summary
  const pricing = state.pricing

  // The scope's default targets: the current session's workspace and the
  // current session, falling back to the first listed entity.
  const currentCwd = sessions?.current === undefined ? undefined : sessions.byId[sessions.current]?.cwd
  const workspaceItems = (workspaces?.items ?? []).map(workspace => ({ id: workspace.path, label: workspace.title }))
  const defaultWorkspacePath = workspaceItems.find(item => item.id === currentCwd)?.id ?? workspaceItems[0]?.id
  const workspaceSessionPaths = new Map<string, string>()
  for (const workspace of workspaces?.items ?? []) {
    for (const sessionId of workspace.sessionIds) workspaceSessionPaths.set(String(sessionId), workspace.path)
  }
  const sessionItems: SessionPickerItem[] = []
  for (const id of sessions?.ids ?? []) {
    const session = sessions?.byId[id]
    if (session === undefined) continue
    const workspacePath = workspaceSessionPaths.get(String(session.id))
    sessionItems.push(workspacePath === undefined
      ? { id: session.id, label: session.displayTitle }
      : { id: session.id, label: session.displayTitle, workspacePath })
  }
  const defaultSessionId = (sessions?.current !== undefined ? sessions.byId[sessions.current]?.id : undefined)
    ?? sessionItems[0]?.id
  const resolved = resolveSelection(selection, defaultWorkspacePath, defaultSessionId)
  const scopeEmpty = resolved === null
  const selectedWorkspacePath = selection.scope === 'session'
    ? resolved?.workspacePath
      ?? selection.workspacePath
      ?? (selection.sessionId === undefined ? defaultWorkspacePath : undefined)
    : undefined
  const sessionPickerItems = selectedWorkspacePath === undefined
    ? sessionItems
    : sessionItems.filter(item => item.workspacePath === selectedWorkspacePath)

  const applySelection = (next: CostUsageSelection): void => {
    setSelection(next)
    const nextResolved = resolveSelection(next, defaultWorkspacePath, defaultSessionId)
    if (nextResolved !== null) void controller.load(nextResolved)
  }

  const changeScope = (scope: CostUsageScope): void => {
    const next: CostUsageSelection = { ...selection, scope }
    if (scope === 'session' && next.sessionId === undefined) {
      const preferred = selection.scope === 'workspace' && next.workspacePath !== undefined
        ? sessionItems.find(item => item.workspacePath === next.workspacePath)
        : sessionItems.find(item => item.id === defaultSessionId)
          ?? sessionItems.find(item => item.workspacePath === defaultWorkspacePath)
          ?? sessionItems[0]
      if (preferred === undefined) {
        delete next.sessionId
      } else {
        next.sessionId = preferred.id
        if (preferred.workspacePath !== undefined) next.workspacePath = preferred.workspacePath
      }
    }
    applySelection(next)
  }

  const changeWorkspace = (workspacePath: string): void => {
    const next: CostUsageSelection = { ...selection, workspacePath }
    if (selection.scope === 'session') {
      const current = sessionItems.find(item => item.id === selection.sessionId && item.workspacePath === workspacePath)
      const first = current ?? sessionItems.find(item => item.workspacePath === workspacePath)
      if (first === undefined) delete next.sessionId
      else next.sessionId = first.id
    }
    applySelection(next)
  }

  const changeSession = (sessionId: string): void => {
    const next: CostUsageSelection = { ...selection, sessionId: sessionId as SessionId }
    const session = sessionItems.find(item => item.id === sessionId)
    if (session?.workspacePath !== undefined) next.workspacePath = session.workspacePath
    else delete next.workspacePath
    applySelection(next)
  }

  const openAdd = (): void => {
    setAdding(true)
    setEditingModel(undefined)
    setWriteFailure(undefined)
  }
  const openEdit = (model: string): void => {
    setEditingModel(model)
    setAdding(false)
    setWriteFailure(undefined)
  }
  const closeEditor = (): void => {
    setAdding(false)
    setEditingModel(undefined)
  }

  const applySave = async (model: string, profile: PricingProfile): Promise<string | undefined> => {
    setSavePending(true)
    const failure = await controller.saveOverride(model, profile)
    setSavePending(false)
    if (failure === undefined) setSavedNotice(true)
    return failure
  }

  const applyReset = (model: string): void => {
    setWriteFailure(undefined)
    setSavedNotice(false)
    void controller.removeOverride(model).then((failure) => {
      if (failure !== undefined) setWriteFailure(failure)
    })
  }

  const applyRefresh = (): void => {
    setWriteFailure(undefined)
    setRefreshPending(true)
    void controller.refresh().then((failure) => {
      setRefreshPending(false)
      if (failure !== undefined) setWriteFailure(failure)
    })
  }

  const fetchedLine = pricing === null || pricing.fetchedAt === null
    ? t('neverFetched')
    : t('fetchedAt').replace('{time}', new Date(pricing.fetchedAt).toLocaleString())
  const editorOpen = adding || editingModel !== undefined

  return (
    <div className={styles['section']}>
      <h1 className={styles['title']}>{t('title')}</h1>
      <p className={styles['intro']}>{t('intro')}</p>

      {summary !== null && (
        <div className={styles['stats']}>
          <StatCell label={t('totalCost')} value={formatUsd(summary.totals.costUsd)} />
          <StatCell label={t('calls')} value={formatTokens(summary.totals.calls)} />
          <StatCell label={t('totalInputTokens')} value={formatTokens(totalInputTokens(summary.totals))} />
          <StatCell label={t('inputTokens')} value={formatTokens(summary.totals.inputTokens)} />
          <StatCell label={t('outputTokens')} value={formatTokens(summary.totals.outputTokens)} />
          <StatCell label={t('cacheReadTokens')} value={formatTokens(summary.totals.cacheReadTokens)} />
          <StatCell label={t('cacheWriteTokens')} value={formatTokens(summary.totals.cacheWriteTokens)} />
        </div>
      )}

      <SegmentedRow
        label={t('scopeLabel')}
        options={[
          { value: 'all', label: t('scopeAll') },
          { value: 'workspace', label: t('scopeWorkspace') },
          { value: 'session', label: t('scopeSession') },
        ]}
        value={selection.scope}
        onSelect={(value) => { changeScope(value as CostUsageScope) }}
      />
      {selection.scope === 'workspace' && (
        <Picker
          kind="workspace"
          label={t('workspacePicker')}
          items={workspaceItems}
          selectedId={resolved?.workspacePath}
          onSelect={changeWorkspace}
          t={t}
        />
      )}
      {selection.scope === 'session' && (
        <div className={styles['targetPickers']}>
          <Picker
            kind="workspace"
            label={t('workspacePicker')}
            items={workspaceItems}
            selectedId={selectedWorkspacePath}
            onSelect={changeWorkspace}
            t={t}
          />
          <Picker
            kind="session"
            label={t('sessionPicker')}
            items={sessionPickerItems}
            selectedId={resolved?.sessionId}
            onSelect={changeSession}
            t={t}
          />
        </div>
      )}
      <SegmentedRow
        label={t('granularityLabel')}
        options={[
          { value: 'day', label: t('granularityDay') },
          { value: 'week', label: t('granularityWeek') },
          { value: 'month', label: t('granularityMonth') },
        ]}
        value={selection.granularity}
        onSelect={(value) => { applySelection({ ...selection, granularity: value as CostUsageGranularity }) }}
      />
      <SegmentedRow
        label={t('dimensionLabel')}
        options={[
          { value: 'api', label: t('dimensionApi') },
          { value: 'model', label: t('dimensionModel') },
        ]}
        value={selection.dimension}
        onSelect={(value) => { applySelection({ ...selection, dimension: value as CostUsageDimension }) }}
      />

      {savedNotice && <p className={styles['saved']}>{t('saved')}</p>}
      {writeFailure !== undefined && <p className={styles['error']}>{writeFailure}</p>}

      <h2 className={styles['subtitle']}>{t('usageTitle')}</h2>
      {scopeEmpty
        ? <p className={styles['empty']}>{selection.scope === 'workspace' ? t('workspaceEmpty') : t('sessionEmpty')}</p>
        : summary === null || summary.rows.length === 0
          ? <p className={styles['empty']}>{t('usageEmpty')}</p>
          : (
            <table className={styles['table']}>
              <thead>
                <tr>
                  <th>{t('group')}</th>
                  <th>{t('calls')}</th>
                  <th>{t('totalInputTokens')}</th>
                  <th>{t('inputTokens')}</th>
                  <th>{t('outputTokens')}</th>
                  <th>{t('cacheReadTokens')}</th>
                  <th>{t('cacheWriteTokens')}</th>
                  <th>{t('cost')}</th>
                  {selection.dimension === 'model' && <th>{t('source')}</th>}
                </tr>
              </thead>
              <tbody>
                {summary.rows.map(row => (
                  <tr key={row.key}>
                    <td>{row.key}</td>
                    <td>{formatTokens(row.calls)}</td>
                    <td>{formatTokens(totalInputTokens(row))}</td>
                    <td>{formatTokens(row.inputTokens)}</td>
                    <td>{formatTokens(row.outputTokens)}</td>
                    <td>{formatTokens(row.cacheReadTokens)}</td>
                    <td>{formatTokens(row.cacheWriteTokens)}</td>
                    <td>{formatUsd(row.costUsd)}</td>
                    {selection.dimension === 'model' && (
                      <td>{row.source === undefined ? '' : <SourceBadge source={row.source} t={t} />}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

      <h2 className={styles['subtitle']}>{t('seriesTitle')}</h2>
      {summary === null || summary.buckets.length === 0
        ? <p className={styles['empty']}>{t('seriesEmpty')}</p>
        : <UsageTimelineChart summary={summary} granularity={selection.granularity} t={t} />}

      <div className={styles['pricingHead']}>
        <h2 className={styles['pricingTitle']}>{t('pricingTitle')}</h2>
        <span className={styles['fetched']}>{fetchedLine}</span>
        <Button size="sm" disabled={refreshPending} onClick={applyRefresh}>{t('refresh')}</Button>
        {state.writable && (
          <Button size="sm" variant="outline" icon={<IconPlusOutline16 />} onClick={openAdd}>{t('addOverride')}</Button>
        )}
      </div>
      <p className={styles['intro']}>{t('pricingIntro')}</p>
      {!state.writable && <p className={styles['empty']}>{t('readOnly')}</p>}
      {pricing !== null && pricing.sourceError !== null && (
        <p className={styles['error']}>{pricing.sourceError}</p>
      )}
      {pricing !== null && (
        <table className={styles['table']}>
          <thead>
            <tr>
              <th>{t('model')}</th>
              <th>{t('priceInput')}</th>
              <th>{t('priceOutput')}</th>
              <th>{t('priceCacheRead')}</th>
              <th>{t('priceCacheWrite')}</th>
              <th>{t('source')}</th>
              {state.writable && <th> </th>}
            </tr>
          </thead>
          <tbody>
            {pricing.models.map(row => (
              <tr key={row.model}>
                <td><ModelCell row={row} /></td>
                <td>{row.input}</td>
                <td>{row.output}</td>
                <td>{row.cacheRead}</td>
                <td>{row.cacheWrite}</td>
                <td><SourceBadge source={row.source} t={t} /></td>
                {state.writable && (
                  <td className={styles['actions']}>
                    <Button size="sm" onClick={() => { openEdit(row.model) }}>{t('edit')}</Button>
                    {row.source === 'manual' && (
                      <Button size="sm" variant="outline" onClick={() => { applyReset(row.model) }}>{t('reset')}</Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editorOpen && pricing !== null && (
        <PriceEditorModal
          key={editingModel ?? 'add'}
          model={editingModel}
          rows={pricing.models}
          defaults={pricing.defaults}
          pending={savePending}
          t={t}
          onClose={closeEditor}
          onSave={applySave}
        />
      )}
    </div>
  )
}
