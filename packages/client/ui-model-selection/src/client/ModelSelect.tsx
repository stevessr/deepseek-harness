/**
 * ModelSelect: the composer's named model seat (`conversation.input.model`).
 * The picker first lists providers, then the selected provider's models. The
 * provider and model panes share one search field. The current model's
 * adapter-owned reasoning levels are directly adjustable in the composer and
 * remain available as named choices in the expanded picker. Data and
 * submission ride the SAME per-session ModelDirectory as the /model popup;
 * no model or effort vocabulary is owned by the browser.
 */
import {
  useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type FocusEvent, type KeyboardEvent,
} from 'react'
import clsx from 'clsx'
import type {
  ModelProviderGroup, ModelReasoningEffort, ModelSelection,
} from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconCheckOutline16, IconChevronDownOutline14, IconChevronLeftOutline14,
  IconChevronRightOutline14, IconSearchOutline16, IconThinkOutline14,
  IconWarningOutline16, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelSelectInjected } from './slots.ts'
import css from './ModelSelect.module.css'

/** Which pane the dropdown shows. */
type Pane = 'providers' | 'models'

/** One dynamic effort row; undefined means preserve the provider default. */
interface EffortChoice {
  key: string
  effort: string | undefined
  label: string
  description?: string
}

/** Model row type carried by the provider group wire contract. */
type ModelCatalogModel = ModelProviderGroup['models'][number]

/** A model row with its resolved selection and presentation-only search text. */
interface ModelChoice {
  key: string
  group: ModelProviderGroup
  model: ModelCatalogModel
  label: string
  description?: string
  selection: ModelSelection
  searchText: string
}

/** Localized labels needed to build ordinary and speed-tier model rows. */
interface TierLabels {
  standard: string
  fast: string
  ultrafast: string
}

/** Build every selectable row for one provider, including valid speed aliases. */
function choicesOf(group: ModelProviderGroup, labels: TierLabels): ModelChoice[] {
  const choices: ModelChoice[] = group.models.map((model) => {
    const label = group.tiers === undefined
      ? model.name
      : `${labels.standard} · ${model.name}`
    return {
      key: model.id,
      group,
      model,
      label,
      ...model.description === undefined ? {} : { description: model.description },
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
      searchText: `${model.id} ${model.name} ${model.description ?? ''} ${label}`.toLowerCase(),
    }
  })
  for (const [tier, modelId] of Object.entries(group.tiers ?? {})) {
    const model = group.models.find(candidate => candidate.id === modelId)
    if (model === undefined) continue
    const label = tier === 'ultrafast' ? labels.ultrafast : labels.fast
    choices.push({
      key: `tier:${tier}`,
      group,
      model,
      label: `${label} · ${model.name}`,
      description: model.id,
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
      searchText: `${model.id} ${model.name} ${label}`.toLowerCase(),
    })
  }
  return choices
}

/**
 * Render the composer's provider-first model seat.
 * @param props - owner lock state, shared directory snapshot, load/select verbs, and locale.
 * @returns The model trigger and its provider, model, search, and effort controls.
 */
export function ModelSelect(
  { locked, available, directory, load, select, t }:
  ModelSelectInjected & { locked: boolean } & PropsLocale<'model'>,
) {
  const state = useSyncExternalStore(
    fn => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  const [open, setOpen] = useState(false)
  const [pane, setPane] = useState<Pane>('providers')
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [pendingEffortIndex, setPendingEffortIndex] = useState<number | null>(null)
  const committedEffortIndexRef = useRef<number | null>(null)
  // The in-menu error strip serves catalog loads (its Retry re-runs the
  // load); a rejected selection announces through the transient toast
  // instead, so the strip renders only while the latest action was a load.
  const lastActionRef = useRef<'load' | 'select'>('load')
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null)
  const toastSeq = useRef(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()

  const tierLabels = useMemo<TierLabels>(() => ({
    standard: t('tier.standard'),
    fast: t('tier.fast'),
    ultrafast: t('tier.ultrafast'),
  }), [t])
  const choicesByProvider = useMemo(() => {
    const result = new Map<string, readonly ModelChoice[]>()
    for (const group of state.groups) result.set(group.id, choicesOf(group, tierLabels))
    return result
  }, [state.groups, tierLabels])
  const allChoices = useMemo(
    () => Array.from(choicesByProvider.values()).flatMap(choices => choices),
    [choicesByProvider],
  )
  const currentChoice = state.current === null
    ? undefined
    : allChoices.find(choice =>
      choice.selection.provider === state.current?.provider && choice.selection.model === state.current.model)
  const reasoning = currentChoice?.model.reasoning
  const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = reasoning === undefined
    ? undefined
    : effectiveEffort === undefined
      ? t('effort.providerDefault')
      : reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort
  const effortChoices = useMemo<readonly EffortChoice[]>(() => reasoning === undefined
    ? []
    : [
      ...reasoning.defaultEffort === undefined
        ? [{ key: 'provider-default', effort: undefined, label: t('effort.providerDefault') }]
        : [],
      ...reasoning.efforts.map((effort: ModelReasoningEffort) => ({
        key: `effort:${effort.id}`,
        effort: effort.id,
        label: effort.name,
        ...effort.description === undefined ? {} : { description: effort.description },
      })),
    ], [reasoning, t])
  const selectedEffortIndex = effortChoices.findIndex(choice => choice.effort === effectiveEffort)
  const effortSliderIndex = pendingEffortIndex
    ?? (selectedEffortIndex === -1 ? 0 : selectedEffortIndex)
  const effortSliderChoice = effortChoices[effortSliderIndex]
  const busy = state.status === 'selecting'
  const normalizedSearch = search.trim().toLowerCase()
  const selectedGroup = selectedProviderId === null
    ? undefined
    : state.groups.find(group => group.id === selectedProviderId)
  const selectedChoices = selectedProviderId === null
    ? []
    : choicesByProvider.get(selectedProviderId) ?? []
  const visibleGroups = useMemo(() => state.groups.filter((group) => {
    if (normalizedSearch === '') return true
    if (group.name.toLowerCase().includes(normalizedSearch)) return true
    if (group.id.toLowerCase().includes(normalizedSearch)) return true
    return (choicesByProvider.get(group.id) ?? []).some(choice => choice.searchText.includes(normalizedSearch))
  }), [choicesByProvider, normalizedSearch, state.groups])
  const visibleModels = useMemo(() => normalizedSearch === ''
    ? selectedChoices
    : selectedChoices.filter(choice => choice.searchText.includes(normalizedSearch)),
  [normalizedSearch, selectedChoices])

  const reload = (): void => {
    lastActionRef.current = 'load'
    load()
  }

  // Mount-time load resolves the trigger label; every open refreshes.
  useEffect(() => {
    if (available) {
      lastActionRef.current = 'load'
      load()
    }
  }, [available, load])

  useEffect(() => {
    if (pane === 'models' && selectedGroup === undefined) {
      setPane('providers')
      setSelectedProviderId(null)
    }
  }, [pane, selectedGroup])

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const closeOutside = (event: MouseEvent): void => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => { document.removeEventListener('mousedown', closeOutside) }
  }, [open, pane])

  if (!available) return null

  const show = (): void => {
    setPane('providers')
    setSelectedProviderId(currentChoice?.group.id ?? null)
    setSearch('')
    setOpen(true)
    reload()
  }

  const close = (restoreFocus = false): void => {
    setOpen(false)
    setPane('providers')
    setSelectedProviderId(null)
    if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus() })
  }

  const moveFocus = (offset: number): void => {
    const items = itemRefs.current.filter(item => item !== null)
    if (items.length === 0) return
    const active = items.findIndex(item => item === document.activeElement)
    const start = active === -1 ? (offset > 0 ? -1 : 0) : active
    const next = (start + offset + items.length) % items.length
    items[next]?.focus()
  }

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      // Escape backs out of the model pane first, then closes.
      if (pane === 'models') setPane('providers')
      else close(true)
      return
    }
    if (!open) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(event.key === 'ArrowDown' ? 1 : -1)
    }
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && rootRef.current?.contains(event.relatedTarget)) return
    close()
  }

  const settleSelection = (accepted: boolean): void => {
    setPendingEffortIndex(null)
    committedEffortIndexRef.current = null
    if (accepted) {
      if (rootRef.current !== null) close(true)
      return
    }
    const message = directory.getSnapshot().error
    if (message !== null) {
      toastSeq.current += 1
      setToast({ seq: toastSeq.current, text: t('error.action', { message }) })
    }
  }

  const choose = (selection: ModelSelection): void => {
    if (state.current?.provider === selection.provider && state.current.model === selection.model) {
      close(true)
      return
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const chooseEffort = (effort: string | undefined, index?: number): void => {
    if (state.current === null) return
    if (effectiveEffort === effort) {
      setPendingEffortIndex(null)
      if (index !== undefined) return
      close(true)
      return
    }
    if (index !== undefined) setPendingEffortIndex(index)
    const selection: ModelSelection = {
      provider: state.current.provider,
      model: state.current.model,
      ...effort === undefined ? {} : { reasoningEffort: effort },
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const commitEffortIndex = (index: number): void => {
    const choice = effortChoices[index]
    if (choice === undefined || committedEffortIndexRef.current === index) return
    committedEffortIndexRef.current = index
    chooseEffort(choice.effort, index)
  }

  const openProvider = (group: ModelProviderGroup): void => {
    const groupChoices = choicesByProvider.get(group.id) ?? []
    const providerMatches = group.name.toLowerCase().includes(normalizedSearch)
      || group.id.toLowerCase().includes(normalizedSearch)
    const modelMatches = groupChoices.some(choice => choice.searchText.includes(normalizedSearch))
    setSelectedProviderId(group.id)
    setPane('models')
    // A provider-only query should not hide every model after drilling in;
    // a model query remains active so the second step shows its match.
    if (normalizedSearch !== '' && providerMatches && !modelMatches) setSearch('')
  }

  const modelLabel = currentChoice?.model.name ?? t('trigger.fallback')
  const triggerLabel = effortLabel === undefined ? modelLabel : `${modelLabel} · ${effortLabel}`
  const triggerAria = currentChoice === undefined
    ? t('trigger.selectAria')
    : effortLabel === undefined
      ? t('trigger.aria', { model: modelLabel })
      : t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
  const searchPlaceholder = pane === 'providers' ? t('search.providers') : t('search.models')
  const searchAria = pane === 'providers' ? t('search.providersAria') : t('search.modelsAria')
  itemRefs.current = []
  let itemIndex = 0
  const itemRef = () => {
    const at = itemIndex++
    return (node: HTMLButtonElement | null) => { itemRefs.current[at] = node }
  }

  return (
    <div ref={rootRef} className={css.root} onKeyDown={onRootKeyDown} onBlur={onBlur}>
      <button
        ref={triggerRef}
        type="button"
        className={css.trigger}
        aria-label={triggerAria}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        title={triggerLabel}
        disabled={locked}
        onClick={() => {
          if (open) close()
          else show()
        }}
      >
        <span className={css.triggerLabel}>{modelLabel}</span>
        <IconChevronDownOutline14 className={clsx(css.chevron, open && css.chevronOpen)} />
      </button>

      {effortChoices.length > 1 && (
        <label className={css.effortSlider} title={effortSliderChoice?.description ?? effortSliderChoice?.label}>
          <IconThinkOutline14 className={css.effortSliderIcon} aria-hidden="true" />
          <input
            className={css.effortSliderInput}
            type="range"
            min={0}
            max={effortChoices.length - 1}
            step={1}
            value={effortSliderIndex}
            aria-label={t('effort.sliderAria')}
            aria-valuetext={effortSliderChoice?.label ?? effortLabel}
            disabled={locked || busy}
            style={{ '--dsh-effort-progress': `${effortSliderIndex / (effortChoices.length - 1) * 100}%` } as CSSProperties}
            onChange={(event) => {
              committedEffortIndexRef.current = null
              setPendingEffortIndex(Number(event.currentTarget.value))
            }}
            onPointerUp={(event) => { commitEffortIndex(Number(event.currentTarget.value)) }}
            onKeyUp={(event) => {
              if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') {
                commitEffortIndex(Number(event.currentTarget.value))
              }
            }}
            onBlur={(event) => { commitEffortIndex(Number(event.currentTarget.value)) }}
          />
          <span className={css.effortSliderValue}>{effortSliderChoice?.label ?? effortLabel}</span>
        </label>
      )}

      {open && (
        <div
          id={`${id}-menu`}
          className={css.menu}
          role="menu"
          aria-label={t('menu.aria')}
          aria-busy={state.status === 'loading' || busy}
        >
          <label className={css.searchBox}>
            <IconSearchOutline16 className={css.searchIcon} />
            <input
              ref={searchRef}
              className={css.searchInput}
              type="search"
              value={search}
              placeholder={searchPlaceholder}
              aria-label={searchAria}
              readOnly={busy}
              onChange={(event) => { setSearch(event.currentTarget.value) }}
            />
          </label>

          {pane === 'providers' && (
            <>
              {state.status === 'loading' && <div className={css.status}>{t('status.loading')}</div>}
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              )}
              {state.failures.map(failure => (
                <div className={css.warning} key={failure.id}>
                  <span>{t('warning.groupLoad', { name: failure.name, message: failure.message })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              ))}
              <div className={clsx(css.groups, 'scrollable')}>
                {visibleGroups.map((group) => {
                  const selected = state.current?.provider === group.id
                  const groupChoices = choicesByProvider.get(group.id) ?? []
                  const providerMatches = normalizedSearch !== ''
                    && (group.name.toLowerCase().includes(normalizedSearch)
                      || group.id.toLowerCase().includes(normalizedSearch))
                  const matchedModels = normalizedSearch === '' || providerMatches
                    ? group.models.length
                    : groupChoices.filter(choice => choice.searchText.includes(normalizedSearch)).length
                  return (
                    <button
                      ref={itemRef()}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      aria-haspopup="menu"
                      className={clsx(css.provider, selected && css.selected)}
                      key={group.id}
                      title={group.name}
                      onClick={() => { openProvider(group) }}
                    >
                      <span className={css.optionCopy}>
                        <span className={css.modelName}>{group.name}</span>
                        <span className={css.description}>
                          {t('provider.models', { count: matchedModels })}
                        </span>
                      </span>
                      <span className={css.providerAction}>
                        {selected ? <IconCheckOutline16 /> : null}
                        <IconChevronRightOutline14 />
                      </span>
                    </button>
                  )
                })}
              </div>
              {state.status === 'ready' && visibleGroups.length === 0 && (
                <div className={css.empty}>{t('empty.providers')}</div>
              )}
            </>
          )}

          {pane === 'models' && (
            <>
              <button
                ref={itemRef()}
                type="button"
                role="menuitem"
                aria-label={t('action.back')}
                className={css.back}
                onClick={() => { setPane('providers') }}
              >
                <IconChevronLeftOutline14 className={css.backIcon} />
                <span>{selectedGroup?.name ?? t('menu.providers')}</span>
              </button>
              {state.status === 'loading' && <div className={css.status}>{t('status.loading')}</div>}
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              )}
              {selectedGroup !== undefined && (
                <div className={clsx(css.groups, 'scrollable')}>
                  <section role="group" aria-labelledby={`${id}-models`} className={css.group}>
                    <div className={css.groupTitle} id={`${id}-models`}>{selectedGroup.name}</div>
                    {visibleModels.map((choice) => {
                      const selected = state.current?.provider === choice.group.id
                        && state.current.model === choice.model.id
                      return (
                        <button
                          ref={itemRef()}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          className={clsx(css.option, selected && css.selected)}
                          key={choice.key}
                          title={choice.label}
                          disabled={busy}
                          onClick={() => { choose(choice.selection) }}
                        >
                          <span className={css.optionCopy}>
                            <span className={css.modelName}>{choice.label}</span>
                            {choice.description !== undefined && (
                              <span className={css.description}>{choice.description}</span>
                            )}
                          </span>
                          <span className={css.check}>
                            {selected ? <IconCheckOutline16 /> : null}
                          </span>
                        </button>
                      )
                    })}
                  </section>
                </div>
              )}
              {state.status === 'ready' && visibleModels.length === 0 && (
                <div className={css.empty}>{t('empty.models')}</div>
              )}
            </>
          )}

          {effortChoices.length > 0 && (
            <div className={css.effortBar} role="group" aria-label={t('effort.quickAria')}>
              <div className={css.effortBarLabel}>{t('effort.quick')}</div>
              <div className={css.effortOptions}>
                {effortChoices.map((level) => {
                  const selected = effectiveEffort === level.effort
                  return (
                    <button
                      ref={itemRef()}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={clsx(css.effortOption, selected && css.effortSelected)}
                      key={level.key}
                      title={level.description ?? level.label}
                      disabled={busy}
                      onClick={() => { chooseEffort(level.effort) }}
                    >
                      {level.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
      {toast !== null && (
        <Toast
          key={toast.seq}
          text={toast.text}
          icon={<IconWarningOutline16 />}
          anchor={rootRef.current?.closest<HTMLElement>('[data-composer-card]') ?? null}
          onDone={() => { setToast(null) }}
        />
      )}
    </div>
  )
}
