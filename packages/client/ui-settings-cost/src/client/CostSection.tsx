/**
 * Cost settings section: whole-user spend totals, the per-group usage table
 * over the 全部/工作区/会话 scope and the api/模型 dimension selectors, the
 * day/week/month usage time series, and the models.dev price table with a
 * refresh action and a manual price editor. Every mutation writes through
 * the wire; the page re-renders from pushed invalidations or the post-apply
 * reload.
 */

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  CostSeriesBucket, CostUsageDimension, CostUsageGranularity,
  CostUsageScope, PriceSource, PricingProfile, PricingRow,
} from '@deepseek-ai/dsh-cost/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { Button, IconPlusOutline16, Input, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-web-react'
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
function Picker({ label, items, selectedId, onSelect, t }: {
  label: string
  items: readonly { id: string; label: string }[]
  selectedId: string | undefined
  onSelect: (id: string) => void
  t: CostT
}): ReactNode {
  const [open, setOpen] = useState(false)
  const selected = items.find(item => item.id === selectedId)
  return (
    <div className={styles['selectorRow']}>
      <span className={styles['selectorLabel']}>{label}</span>
      <Menu
        open={open}
        align="start"
        anchor={(
          <Button
            size="sm"
            variant="ghost"
            aria-haspopup="menu"
            aria-expanded={open}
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
  const sessionId = selection.sessionId ?? defaultSessionId
  return sessionId === undefined ? null : { ...selection, sessionId }
}

/** One group cell of the usage series table: token volume and spend. */
function SeriesCell({ bucket, groupKey }: { bucket: CostSeriesBucket; groupKey: string }): ReactNode {
  const group = bucket.groups.find(candidate => candidate.key === groupKey)
  if (group === undefined) return <span className={styles['seriesDash']}>–</span>
  return (
    <span className={styles['seriesCell']}>
      <span>{formatTokens(totalInputTokens(group) + group.outputTokens)}</span>
      <span className={styles['seriesCost']}>{formatUsd(group.costUsd)}</span>
    </span>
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
              value={draft.modelId}
              placeholder={t('modelIdPlaceholder')}
              onChange={(event) => { patch('modelId', event.target.value) }}
            />
          </label>
        )}
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceInput')}</span>
          <Input inputMode="decimal" value={draft.input} onChange={(event) => { patch('input', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceOutput')}</span>
          <Input inputMode="decimal" value={draft.output} onChange={(event) => { patch('output', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceCacheRead')}</span>
          <Input inputMode="decimal" value={draft.cacheRead} onChange={(event) => { patch('cacheRead', event.target.value) }} />
        </label>
        <label className={styles['editorField']}>
          <span className={styles['editorLabel']}>{t('priceCacheWrite')}</span>
          <Input inputMode="decimal" value={draft.cacheWrite} onChange={(event) => { patch('cacheWrite', event.target.value) }} />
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
  const sessionItems = (sessions?.ids ?? []).map(id => sessions?.byId[id]).filter(summary => summary !== undefined)
    .map(summary => ({ id: summary.id, label: summary.displayTitle }))
  const defaultSessionId = (sessions?.current !== undefined ? sessions.byId[sessions.current]?.id : undefined)
    ?? sessionItems[0]?.id
  const resolved = resolveSelection(selection, defaultWorkspacePath, defaultSessionId)
  const scopeEmpty = resolved === null

  const applySelection = (next: CostUsageSelection): void => {
    setSelection(next)
    const nextResolved = resolveSelection(next, defaultWorkspacePath, defaultSessionId)
    if (nextResolved !== null) void controller.load(nextResolved)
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
  const seriesColumns = summary === null ? [] : summary.rows.map(row => row.key)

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
        onSelect={(value) => { applySelection({ ...selection, scope: value as CostUsageScope }) }}
      />
      {selection.scope === 'workspace' && (
        <Picker
          label={t('workspacePicker')}
          items={workspaceItems}
          selectedId={resolved?.workspacePath}
          onSelect={(id) => { applySelection({ ...selection, workspacePath: id }) }}
          t={t}
        />
      )}
      {selection.scope === 'session' && (
        <Picker
          label={t('sessionPicker')}
          items={sessionItems}
          selectedId={resolved?.sessionId}
          onSelect={(id) => { applySelection({ ...selection, sessionId: id as SessionId }) }}
          t={t}
        />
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
        : (
          <div className={styles['seriesScroll']}>
            <table className={styles['table']}>
              <thead>
                <tr>
                  <th>{t('seriesBucket')}</th>
                  {seriesColumns.map(key => <th key={key}>{key}</th>)}
                  <th>{t('seriesTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.buckets.map(bucket => (
                  <tr key={bucket.start}>
                    <td>{formatBucketLabel(bucket.start, bucket.end, selection.granularity)}</td>
                    {seriesColumns.map(key => (
                      <td key={key}><SeriesCell bucket={bucket} groupKey={key} /></td>
                    ))}
                    <td>
                      <span className={styles['seriesCell']}>
                        <span>{formatTokens(totalInputTokens(bucket.totals) + bucket.totals.outputTokens)}</span>
                        <span className={styles['seriesCost']}>{formatUsd(bucket.totals.costUsd)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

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
