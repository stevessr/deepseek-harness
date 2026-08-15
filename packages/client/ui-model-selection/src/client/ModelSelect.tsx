/**
 * ModelSelect: the composer's named model seat (`conversation.input.model`).
 * The first dropdown surface lists the current provider's models and the
 * adapter-owned reasoning levels. More settings expands to a provider/model
 * preview and an effort preview without introducing a second catalog. Data
 * and submission ride the SAME per-session ModelDirectory as the /model
 * popup; no model or effort vocabulary is owned by the browser.
 */
import {
  useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
  type FocusEvent, type KeyboardEvent,
} from 'react'
import clsx from 'clsx'
import type {
  ModelProviderGroup, ModelReasoningEffort, ModelSelection,
} from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconCheckOutline16, IconChevronDownOutline14, IconChevronLeftOutline14,
  IconChevronRightOutline14, IconSearchOutline16, IconWarningOutline16, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelSelectInjected } from './slots.ts'
import css from './ModelSelect.module.css'

/** Which pane the dropdown shows. */
type Pane = 'models' | 'settings'

/** Section shown by the expanded settings surface. */
type SettingsSection = 'provider' | 'effort'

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
  const [pane, setPane] = useState<Pane>('models')
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('provider')
  const [hoveredProviderId, setHoveredProviderId] = useState<string | null>(null)
  const [hoveredEffortId, setHoveredEffortId] = useState<string | undefined>(undefined)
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
  const hoveredProvider = visibleGroups.find(group => group.id === hoveredProviderId)
    ?? visibleGroups[0]
  const hoveredProviderChoices = hoveredProvider === undefined
    ? []
    : choicesByProvider.get(hoveredProvider.id) ?? []
  const visibleHoveredProviderChoices = normalizedSearch === ''
    ? hoveredProviderChoices
    : hoveredProvider !== undefined
      && (hoveredProvider.name.toLowerCase().includes(normalizedSearch)
        || hoveredProvider.id.toLowerCase().includes(normalizedSearch))
      ? hoveredProviderChoices
      : hoveredProviderChoices.filter(choice => choice.searchText.includes(normalizedSearch))
  const hoveredEffort = effortChoices.find(choice => choice.key === hoveredEffortId)
    ?? effortChoices.find(choice => choice.effort === effectiveEffort)
    ?? effortChoices[0]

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
    if (pane === 'models' && selectedGroup === undefined && state.groups.length > 0) {
      setPane('settings')
      setSelectedProviderId(null)
    }
  }, [pane, selectedGroup, state.groups.length])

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
    setPane('models')
    setSelectedProviderId(currentChoice?.group.id ?? state.current?.provider ?? null)
    setSearch('')
    setOpen(true)
    reload()
  }

  const showSettings = (): void => {
    setSettingsSection('provider')
    setHoveredProviderId(selectedProviderId ?? state.groups[0]?.id ?? null)
    setHoveredEffortId(effortChoices.find(choice => choice.effort === effectiveEffort)?.key)
    setPane('settings')
  }

  const close = (restoreFocus = false): void => {
    setOpen(false)
    setPane('models')
    setSelectedProviderId(null)
    setHoveredProviderId(null)
    setHoveredEffortId(undefined)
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
      if (pane === 'settings') setPane('models')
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

  const chooseEffort = (effort: string | undefined): void => {
    if (state.current === null) return
    if (effectiveEffort === effort) {
      close(true)
      return
    }
    const selection: ModelSelection = {
      provider: state.current.provider,
      model: state.current.model,
      ...effort === undefined ? {} : { reasoningEffort: effort },
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const modelLabel = currentChoice?.model.name ?? t('trigger.fallback')
  const triggerLabel = effortLabel === undefined ? modelLabel : `${modelLabel} · ${effortLabel}`
  const triggerAria = currentChoice === undefined
    ? t('trigger.selectAria')
    : effortLabel === undefined
      ? t('trigger.aria', { model: modelLabel })
      : t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
  const searchPlaceholder = pane === 'models' ? t('search.models') : t('search.providers')
  const searchAria = pane === 'models' ? t('search.modelsAria') : t('search.providersAria')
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

          {pane === 'models' && (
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
              {state.status === 'ready' && (selectedGroup === undefined || visibleModels.length === 0) && (
                <div className={css.empty}>{t('empty.models')}</div>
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

              <button
                ref={itemRef()}
                type="button"
                role="menuitem"
                className={css.moreSettings}
                onClick={showSettings}
              >
                <span className={css.optionCopy}>
                  <span className={css.modelName}>{t('action.moreSettings')}</span>
                  <span className={css.description}>{t('menu.settings')}</span>
                </span>
                <IconChevronRightOutline14 className={css.moreSettingsIcon} />
              </button>
            </>
          )}

          {pane === 'settings' && (
            <>
              <button
                ref={itemRef()}
                type="button"
                role="menuitem"
                aria-label={t('action.back')}
                className={css.back}
                onClick={() => { setPane('models') }}
              >
                <IconChevronLeftOutline14 className={css.backIcon} />
                <span>{t('action.back')}</span>
              </button>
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

              <div className={css.settingsLayout}>
                <div className={css.settingsRail} role="group" aria-label={t('menu.settings')}>
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitem"
                    aria-pressed={settingsSection === 'provider'}
                    className={clsx(css.settingsRow, settingsSection === 'provider' && css.settingsRowActive)}
                    onMouseEnter={() => { setSettingsSection('provider') }}
                    onFocus={() => { setSettingsSection('provider') }}
                    onClick={() => { setSettingsSection('provider') }}
                  >
                    <span className={css.settingsRowCopy}>
                      <span className={css.settingsRowLabel}>{t('settings.provider')}</span>
                      <span className={css.settingsRowValue}>{selectedGroup?.name ?? t('settings.unavailable')}</span>
                    </span>
                    <IconChevronRightOutline14 className={css.settingsRowIcon} />
                  </button>
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitem"
                    aria-pressed={settingsSection === 'effort'}
                    className={clsx(css.settingsRow, settingsSection === 'effort' && css.settingsRowActive)}
                    disabled={effortChoices.length === 0}
                    onMouseEnter={() => { setSettingsSection('effort') }}
                    onFocus={() => { setSettingsSection('effort') }}
                    onClick={() => { setSettingsSection('effort') }}
                  >
                    <span className={css.settingsRowCopy}>
                      <span className={css.settingsRowLabel}>{t('settings.effort')}</span>
                      <span className={css.settingsRowValue}>{effortLabel ?? t('settings.unavailable')}</span>
                    </span>
                    <IconChevronRightOutline14 className={css.settingsRowIcon} />
                  </button>
                </div>

                {settingsSection === 'provider' ? (
                  <div className={css.settingsPanel} role="group" aria-label={t('settings.provider')}>
                    <div className={css.settingsPanelTitle}>
                      {hoveredProvider?.name ?? t('empty.providers')}
                    </div>
                    <div className={css.settingsPanelBody}>
                      <div className={clsx(css.settingsProviderList, 'scrollable')}>
                        {visibleGroups.map((group) => {
                          const groupChoices = choicesByProvider.get(group.id) ?? []
                          const providerMatches = normalizedSearch !== ''
                            && (group.name.toLowerCase().includes(normalizedSearch)
                              || group.id.toLowerCase().includes(normalizedSearch))
                          const matchedModels = normalizedSearch === '' || providerMatches
                            ? group.models.length
                            : groupChoices.filter(choice => choice.searchText.includes(normalizedSearch)).length
                          const hovered = hoveredProvider?.id === group.id
                          return (
                            <button
                              ref={itemRef()}
                              type="button"
                              role="menuitem"
                              aria-current={hovered ? 'true' : undefined}
                              className={clsx(css.settingsProviderOption, hovered && css.settingsProviderOptionActive)}
                              key={group.id}
                              title={group.name}
                              onMouseEnter={() => { setHoveredProviderId(group.id) }}
                              onFocus={() => { setHoveredProviderId(group.id) }}
                              onClick={() => { setHoveredProviderId(group.id) }}
                            >
                              <span className={css.optionCopy}>
                                <span className={css.modelName}>{group.name}</span>
                                <span className={css.description}>
                                  {t('provider.models', { count: matchedModels })}
                                </span>
                              </span>
                            </button>
                          )
                        })}
                        {state.status === 'ready' && visibleGroups.length === 0 && (
                          <div className={css.empty}>{t('empty.providers')}</div>
                        )}
                      </div>
                      <div className={clsx(css.settingsModelPreview, 'scrollable')}>
                        {visibleHoveredProviderChoices.map((choice) => {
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
                        {state.status === 'ready' && visibleHoveredProviderChoices.length === 0 && (
                          <div className={css.empty}>{t('empty.models')}</div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={css.settingsPanel} role="group" aria-label={t('settings.effort')}>
                    <div className={css.settingsPanelTitle}>{t('effort.quick')}</div>
                    {effortChoices.length > 0 ? (
                      <>
                        <div className={css.settingsEffortOptions}>
                          {effortChoices.map((level) => {
                            const selected = effectiveEffort === level.effort
                            return (
                              <button
                                ref={itemRef()}
                                type="button"
                                role="menuitemradio"
                                aria-checked={selected}
                                className={clsx(css.settingsEffortOption, selected && css.effortSelected)}
                                key={level.key}
                                title={level.description ?? level.label}
                                disabled={busy}
                                onMouseEnter={() => { setHoveredEffortId(level.key) }}
                                onFocus={() => { setHoveredEffortId(level.key) }}
                                onClick={() => { chooseEffort(level.effort) }}
                              >
                                <span className={css.optionCopy}>
                                  <span className={css.modelName}>{level.label}</span>
                                  {level.description !== undefined && (
                                    <span className={css.description}>{level.description}</span>
                                  )}
                                </span>
                                <span className={css.check}>
                                  {selected ? <IconCheckOutline16 /> : null}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                        {hoveredEffort !== undefined && (
                          <div className={css.settingsDescription}>
                            {hoveredEffort.description ?? hoveredEffort.label}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className={css.empty}>{t('settings.unavailable')}</div>
                    )}
                  </div>
                )}
              </div>
            </>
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
