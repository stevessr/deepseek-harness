/**
 * Cost settings section: whole-user spend totals, the per-model usage table,
 * and the models.dev price table with a refresh action and a manual price
 * editor. Every mutation writes through the wire; the page re-renders from
 * pushed invalidations or the post-apply reload.
 */

import { useState } from 'react'
import type { ReactNode } from 'react'
import type { PriceSource, PricingProfile, PricingRow } from '@deepseek-ai/dsh-cost/client'
import type { IApiClient } from '@deepseek-ai/dsh-api-remotes/client'
import { Button, IconPlusOutline16, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-web-react'
import { CostSettingsStore, formatTokens, formatUsd } from './store.ts'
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
  /** Wire faces the page reads and the editor writes through. */
  api: Pick<IApiClient, 'cost' | 'settings'>
  /** Section copy. */
  t: CostT
}

/** Props delivered by the slot outlet: the inject face spread flat. */
export type CostSectionProps = Partial<CostSectionInjected>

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
 * @param props - slot-delivered injected dependencies.
 * @returns the section, or null while the shell has not injected yet.
 */
export function CostSection(props: CostSectionProps): ReactNode {
  const { controller, useSnapshot, api, t } = props
  if (controller === undefined || useSnapshot === undefined || api === undefined || t === undefined) return null
  return <Loaded injected={{ controller, useSnapshot, api, t }} />
}

function Loaded({ injected }: { injected: CostSectionInjected }): ReactNode {
  const { controller, t } = injected
  const state = injected.useSnapshot(snapshot => snapshot)
  const [editingModel, setEditingModel] = useState<string | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  const [writeFailure, setWriteFailure] = useState<string | undefined>(undefined)
  const [savedNotice, setSavedNotice] = useState(false)
  const [savePending, setSavePending] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)

  if (state.status === 'idle') void controller.load()
  if (state.status === 'error') {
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
  const editingRow = editingModel === undefined
    ? undefined
    : pricing?.models.find(row => row.model === editingModel)
  const editorOpen = adding || (editingModel !== undefined && editingRow !== undefined)

  return (
    <div className={styles['section']}>
      <h1 className={styles['title']}>{t('title')}</h1>
      <p className={styles['intro']}>{t('intro')}</p>

      {summary !== null && (
        <div className={styles['stats']}>
          <StatCell label={t('totalCost')} value={formatUsd(summary.totals.costUsd)} />
          <StatCell label={t('calls')} value={formatTokens(summary.totals.calls)} />
          <StatCell label={t('inputTokens')} value={formatTokens(summary.totals.inputTokens)} />
          <StatCell label={t('outputTokens')} value={formatTokens(summary.totals.outputTokens)} />
          <StatCell label={t('cacheReadTokens')} value={formatTokens(summary.totals.cacheReadTokens)} />
          <StatCell label={t('cacheWriteTokens')} value={formatTokens(summary.totals.cacheWriteTokens)} />
        </div>
      )}

      {savedNotice && <p className={styles['saved']}>{t('saved')}</p>}
      {writeFailure !== undefined && <p className={styles['error']}>{writeFailure}</p>}

      <h2 className={styles['subtitle']}>{t('usageTitle')}</h2>
      {summary === null || summary.rows.length === 0
        ? <p className={styles['empty']}>{t('usageEmpty')}</p>
        : (
          <table className={styles['table']}>
            <thead>
              <tr>
                <th>{t('model')}</th>
                <th>{t('calls')}</th>
                <th>{t('inputTokens')}</th>
                <th>{t('outputTokens')}</th>
                <th>{t('cacheReadTokens')}</th>
                <th>{t('cacheWriteTokens')}</th>
                <th>{t('cost')}</th>
                <th>{t('source')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map(row => (
                <tr key={row.model}>
                  <td>{row.model}</td>
                  <td>{formatTokens(row.calls)}</td>
                  <td>{formatTokens(row.inputTokens)}</td>
                  <td>{formatTokens(row.outputTokens)}</td>
                  <td>{formatTokens(row.cacheReadTokens)}</td>
                  <td>{formatTokens(row.cacheWriteTokens)}</td>
                  <td>{formatUsd(row.costUsd)}</td>
                  <td><SourceBadge source={row.source} t={t} /></td>
                </tr>
              ))}
            </tbody>
          </table>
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
