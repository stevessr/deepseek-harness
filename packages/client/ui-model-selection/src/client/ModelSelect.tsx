/**
 * ModelSelect: the composer's named model seat (`conversation.input.model`).
 * The first dropdown surface lists the current provider's models and an
 * adapter-owned reasoning slider. More settings opens provider/model, service-tier,
 * and effort flyouts beside the menu without introducing a second catalog. Data
 * and submission ride the SAME per-session ModelDirectory as the /model
 * popup; no model or effort vocabulary is owned by the browser.
 */
import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type FocusEvent, type KeyboardEvent, type RefObject,
} from 'react'
import clsx from 'clsx'
import type {
  ModelProviderGroup, ModelReasoningEffort, ModelSelection, ModelServiceTier,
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

/** Flyout shown by the expanded settings surface. */
type SettingsSection = 'provider' | 'serviceTier' | 'effort' | null

/** Fixed viewport coordinates for one settings flyout. */
interface FlyoutPosition {
  left: number
  top: number
}

const FLYOUT_GAP = 10
const FLYOUT_VIEWPORT_INSET = 12
const FLYOUT_CLOSE_DELAY = 200

/** One dynamic effort row; undefined means preserve the provider default. */
interface EffortChoice {
  key: string
  effort: string | undefined
  label: string
  description?: string
}

/** One service tier choice from the selected model's capability. */
interface ServiceTierChoice {
  key: string
  tier: string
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

/** Limit a coordinate to the visible document viewport. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Locate a side card beside its anchor without letting either axis leave the viewport.
 * @param anchor - visible rectangle of the row or parent card that owns the flyout.
 * @param flyout - measured rectangle of the card to place.
 * @returns Fixed viewport coordinates for the card.
 */
function resolveFlyoutPosition(anchor: DOMRect, flyout: DOMRect): FlyoutPosition {
  const width = document.documentElement.clientWidth || window.innerWidth
  const height = document.documentElement.clientHeight || window.innerHeight
  const maxLeft = Math.max(FLYOUT_VIEWPORT_INSET, width - flyout.width - FLYOUT_VIEWPORT_INSET)
  const maxTop = Math.max(FLYOUT_VIEWPORT_INSET, height - flyout.height - FLYOUT_VIEWPORT_INSET)
  const roomRight = width - FLYOUT_VIEWPORT_INSET - anchor.right
  const roomLeft = anchor.left - FLYOUT_VIEWPORT_INSET
  const preferredLeft = roomRight >= flyout.width + FLYOUT_GAP || roomRight >= roomLeft
    ? anchor.right + FLYOUT_GAP
    : anchor.left - FLYOUT_GAP - flyout.width
  return {
    left: clamp(preferredLeft, FLYOUT_VIEWPORT_INSET, maxLeft),
    top: clamp(anchor.top, FLYOUT_VIEWPORT_INSET, maxTop),
  }
}

/**
 * Keep one outboard card aligned with a moving anchor while it remains open.
 * @param active - whether both anchor and flyout are rendered.
 * @param anchorRef - row or card that owns the flyout.
 * @param flyoutRef - fixed-position flyout whose dimensions determine placement.
 * @param contentKey - changes when the visible card content may resize.
 * @returns Null while measuring, then the viewport coordinates for the card.
 */
function useFlyoutPlacement(
  active: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  flyoutRef: RefObject<HTMLDivElement | null>,
  contentKey: string,
): FlyoutPosition | null {
  const [position, setPosition] = useState<FlyoutPosition | null>(null)

  useLayoutEffect(() => {
    if (!active) {
      setPosition(null)
      return
    }
    const anchor = anchorRef.current
    const flyout = flyoutRef.current
    if (anchor === null || flyout === null) return
    const reposition = (): void => {
      const next = resolveFlyoutPosition(anchor.getBoundingClientRect(), flyout.getBoundingClientRect())
      setPosition(current => current?.left === next.left && current.top === next.top ? current : next)
    }
    reposition()
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(reposition)
    observer?.observe(anchor)
    observer?.observe(flyout)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
      observer?.disconnect()
    }
  }, [active, anchorRef, contentKey, flyoutRef])

  return position
}

/** Hide a card until its fixed viewport coordinates have been measured. */
function flyoutStyle(position: FlyoutPosition | null): CSSProperties {
  return position === null ? { visibility: 'hidden' } : { left: position.left, top: position.top }
}

/** Localize the built-in service-tier ids while preserving custom adapter names. */
function serviceTierLabel(tier: ModelServiceTier, labels: TierLabels): string {
  if (tier.id === 'standard') return labels.standard
  if (tier.id === 'fast') return labels.fast
  if (tier.id === 'ultrafast') return labels.ultrafast
  return tier.name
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
        ...model.serviceTiers?.defaultTier === undefined
          ? {}
          : { serviceTier: model.serviceTiers.defaultTier },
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
        ...model.serviceTiers?.defaultTier === undefined
          ? {}
          : { serviceTier: model.serviceTiers.defaultTier },
      } satisfies ModelSelection,
      searchText: `${model.id} ${model.name} ${label}`.toLowerCase(),
    })
  }
  return choices
}

/**
 * Render the composer's provider-first model seat.
 * @param props - owner lock state, shared directory snapshot, load/select verbs, and locale.
 * @returns The model trigger and its provider, model, search, service-tier, and effort controls.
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
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(null)
  const [hoveredProviderId, setHoveredProviderId] = useState<string | null>(null)
  const [sliderIndex, setSliderIndex] = useState(0)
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
  const providerRowRef = useRef<HTMLDivElement | null>(null)
  // The model card belongs to the provider option currently under the
  // pointer/focus, not to the provider card itself. Keeping the anchor in a
  // ref lets placement observe that exact row without adding DOM nodes to
  // the model directory state.
  const hoveredProviderRef = useRef<HTMLButtonElement | null>(null)
  const serviceTierRowRef = useRef<HTMLDivElement | null>(null)
  const effortRowRef = useRef<HTMLDivElement | null>(null)
  const providerFlyoutRef = useRef<HTMLDivElement | null>(null)
  const modelFlyoutRef = useRef<HTMLDivElement | null>(null)
  const serviceTierFlyoutRef = useRef<HTMLDivElement | null>(null)
  const effortFlyoutRef = useRef<HTMLDivElement | null>(null)
  const settingsCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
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
  const serviceTiers = currentChoice?.model.serviceTiers
  const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
  const effectiveServiceTier = state.current?.serviceTier ?? serviceTiers?.defaultTier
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
  const serviceTierChoices = useMemo<readonly ServiceTierChoice[]>(() => serviceTiers === undefined
    ? []
    : serviceTiers.tiers.map((tier: ModelServiceTier) => ({
      key: `service-tier:${tier.id}`,
      tier: tier.id,
      label: serviceTierLabel(tier, tierLabels),
      ...tier.description === undefined ? {} : { description: tier.description },
    })), [serviceTiers, tierLabels])
  const serviceTierLabelValue = effectiveServiceTier === undefined
    ? undefined
    : serviceTierChoices.find(choice => choice.tier === effectiveServiceTier)?.label ?? effectiveServiceTier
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
  const hoveredProvider = hoveredProviderId === null
    ? undefined
    : visibleGroups.find(group => group.id === hoveredProviderId)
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
  const effectiveEffortIndex = effortChoices.findIndex(choice => choice.effort === effectiveEffort)
  const normalizedSliderIndex = Math.min(
    Math.max(sliderIndex, 0),
    Math.max(effortChoices.length - 1, 0),
  )
  const sliderChoice = effortChoices[normalizedSliderIndex]
  const sliderProgress = effortChoices.length < 2
    ? 0
    : (normalizedSliderIndex / (effortChoices.length - 1)) * 100
  const providerContentKey = JSON.stringify(visibleGroups.map(group => [group.id, group.name]))
  const modelContentKey = JSON.stringify([
    hoveredProvider?.id,
    visibleHoveredProviderChoices.map(choice => choice.key),
  ])
  const effortContentKey = JSON.stringify(effortChoices.map(choice => choice.key))
  const serviceTierContentKey = JSON.stringify(serviceTierChoices.map(choice => choice.key))
  const settingsOpen = open && pane === 'settings'
  const providerFlyoutPosition = useFlyoutPlacement(
    settingsOpen && settingsSection === 'provider',
    providerRowRef,
    providerFlyoutRef,
    providerContentKey,
  )
  const modelFlyoutPosition = useFlyoutPlacement(
    settingsOpen && settingsSection === 'provider'
      && hoveredProvider !== undefined && providerFlyoutPosition !== null,
    hoveredProviderRef,
    modelFlyoutRef,
    `${providerFlyoutPosition?.left ?? ''}:${providerFlyoutPosition?.top ?? ''}:${modelContentKey}`,
  )
  const serviceTierFlyoutPosition = useFlyoutPlacement(
    settingsOpen && settingsSection === 'serviceTier',
    serviceTierRowRef,
    serviceTierFlyoutRef,
    serviceTierContentKey,
  )
  const effortFlyoutPosition = useFlyoutPlacement(
    settingsOpen && settingsSection === 'effort',
    effortRowRef,
    effortFlyoutRef,
    effortContentKey,
  )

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
    setSliderIndex(effectiveEffortIndex === -1 ? 0 : effectiveEffortIndex)
  }, [effectiveEffortIndex, effortChoices])

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const closeOutside = (event: MouseEvent): void => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false)
        setSettingsSection(null)
        setHoveredProviderId(null)
      }
    }
    document.addEventListener('mousedown', closeOutside)
    return () => { document.removeEventListener('mousedown', closeOutside) }
  }, [open, pane])

  useEffect(() => () => {
    if (settingsCloseTimerRef.current !== null) clearTimeout(settingsCloseTimerRef.current)
  }, [])

  if (!available) return null

  const cancelSettingsFlyoutClose = (): void => {
    if (settingsCloseTimerRef.current === null) return
    clearTimeout(settingsCloseTimerRef.current)
    settingsCloseTimerRef.current = null
  }

  const dismissSettingsFlyouts = (): void => {
    cancelSettingsFlyoutClose()
    setSettingsSection(null)
    setHoveredProviderId(null)
    hoveredProviderRef.current = null
  }

  const openSettingsFlyout = (section: Exclude<SettingsSection, null>): void => {
    cancelSettingsFlyoutClose()
    if (settingsSection === section) return
    setSettingsSection(section)
    setHoveredProviderId(null)
  }

  const scheduleSettingsFlyoutClose = (section: Exclude<SettingsSection, null>): void => {
    cancelSettingsFlyoutClose()
    settingsCloseTimerRef.current = setTimeout(() => {
      settingsCloseTimerRef.current = null
      setSettingsSection(current => current === section ? null : current)
      if (section === 'provider') {
        setHoveredProviderId(null)
        hoveredProviderRef.current = null
      }
    }, FLYOUT_CLOSE_DELAY)
  }

  const showProviderModels = (providerId: string, anchor: HTMLButtonElement): void => {
    cancelSettingsFlyoutClose()
    hoveredProviderRef.current = anchor
    setHoveredProviderId(providerId)
  }

  const show = (): void => {
    cancelSettingsFlyoutClose()
    setPane('models')
    setSelectedProviderId(currentChoice?.group.id ?? state.current?.provider ?? null)
    setSearch('')
    setOpen(true)
    reload()
  }

  const showSettings = (): void => {
    dismissSettingsFlyouts()
    setPane('settings')
  }

  const close = (restoreFocus = false): void => {
    setOpen(false)
    setPane('models')
    setSelectedProviderId(null)
    dismissSettingsFlyouts()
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
      // Escape dismisses a settings flyout, then backs out of settings.
      if (pane === 'settings' && settingsSection !== null) {
        dismissSettingsFlyouts()
      } else if (pane === 'settings') setPane('models')
      else close(true)
      return
    }
    if (!open) return
    if (event.target instanceof HTMLInputElement && event.target.type === 'range') return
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
    setSliderIndex(effectiveEffortIndex === -1 ? 0 : effectiveEffortIndex)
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
      ...effectiveServiceTier === undefined ? {} : { serviceTier: effectiveServiceTier },
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const chooseServiceTier = (tier: string | undefined): void => {
    if (state.current === null) return
    if (effectiveServiceTier === tier) {
      close(true)
      return
    }
    const selection: ModelSelection = {
      provider: state.current.provider,
      model: state.current.model,
      ...effectiveEffort === undefined ? {} : { reasoningEffort: effectiveEffort },
      ...tier === undefined ? {} : { serviceTier: tier },
    }
    lastActionRef.current = 'select'
    void select(selection).then(settleSelection)
  }

  const commitSlider = (): void => {
    const choice = effortChoices[normalizedSliderIndex]
    if (choice === undefined || choice.effort === effectiveEffort) return
    chooseEffort(choice.effort)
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
        <span className={css.triggerLabel}>{triggerLabel}</span>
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
                <div className={css.effortBar} role="group" aria-label={t('effort.quick')}>
                  <div className={css.effortBarHeader}>
                    <span className={css.effortBarLabel}>{t('effort.quick')}</span>
                    <span className={css.effortBarValue}>{sliderChoice?.label}</span>
                  </div>
                  <div
                    className={css.effortSliderWrap}
                    style={{
                      '--effort-slider-progress': `${sliderProgress}%`,
                      '--effort-slider-count': effortChoices.length,
                    } as CSSProperties}
                  >
                    <input
                      className={css.effortSlider}
                      type="range"
                      min={0}
                      max={effortChoices.length - 1}
                      step={1}
                      value={normalizedSliderIndex}
                      aria-label={t('effort.quickAria')}
                      aria-valuetext={sliderChoice?.label}
                      title={sliderChoice?.description ?? sliderChoice?.label}
                      disabled={busy}
                      onChange={(event) => { setSliderIndex(Number(event.currentTarget.value)) }}
                      onPointerUp={commitSlider}
                      onBlur={commitSlider}
                      onKeyUp={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          commitSlider()
                        }
                      }}
                    />
                    <div className={css.effortTickLabels} aria-hidden="true">
                      {effortChoices.map(level => (
                        <span
                          className={clsx(
                            css.effortTick,
                            level.effort === sliderChoice?.effort && css.effortTickSelected,
                          )}
                          key={level.key}
                        >
                          {level.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  {sliderChoice?.description !== undefined && (
                    <div className={css.effortSliderDescription}>{sliderChoice.description}</div>
                  )}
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

              <div className={css.settingsRows} role="group" aria-label={t('menu.settings')}>
                <div
                  ref={providerRowRef}
                  className={css.settingsRowWrap}
                  onMouseEnter={() => { openSettingsFlyout('provider') }}
                  onMouseLeave={() => { scheduleSettingsFlyoutClose('provider') }}
                >
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={settingsSection === 'provider'}
                    className={clsx(css.settingsRow, settingsSection === 'provider' && css.settingsRowActive)}
                    onFocus={() => { openSettingsFlyout('provider') }}
                    onClick={() => {
                      if (settingsSection === 'provider') dismissSettingsFlyouts()
                      else openSettingsFlyout('provider')
                    }}
                  >
                    <span className={css.settingsRowCopy}>
                      <span className={css.settingsRowLabel}>{t('settings.providerModel')}</span>
                      <span className={css.settingsRowValue}>
                        {currentChoice === undefined
                          ? selectedGroup?.name ?? t('settings.unavailable')
                          : `${currentChoice.group.name} · ${modelLabel}`}
                      </span>
                    </span>
                    <IconChevronRightOutline14 className={css.settingsRowIcon} />
                  </button>

                  {settingsSection === 'provider' && (
                    <div
                      ref={providerFlyoutRef}
                      className={clsx(css.settingsFlyout, css.settingsProviderFlyout)}
                      style={flyoutStyle(providerFlyoutPosition)}
                      role="menu"
                      aria-label={t('settings.provider')}
                      onMouseEnter={cancelSettingsFlyoutClose}
                      onMouseLeave={() => { scheduleSettingsFlyoutClose('provider') }}
                    >
                      <div className={css.settingsFlyoutTitle}>{t('settings.provider')}</div>
                      <div className={clsx(css.settingsFlyoutList, 'scrollable')}>
                        {visibleGroups.map((group) => {
                          const groupChoices = choicesByProvider.get(group.id) ?? []
                          const providerMatches = normalizedSearch !== ''
                            && (group.name.toLowerCase().includes(normalizedSearch)
                              || group.id.toLowerCase().includes(normalizedSearch))
                          const matchedModels = normalizedSearch === '' || providerMatches
                            ? group.models.length
                            : groupChoices.filter(choice => choice.searchText.includes(normalizedSearch)).length
                          const hovered = hoveredProvider?.id === group.id
                          const selected = state.current?.provider === group.id
                          return (
                            <button
                              ref={itemRef()}
                              type="button"
                              role="menuitem"
                              aria-current={selected ? 'true' : undefined}
                              aria-haspopup="menu"
                              aria-expanded={hovered}
                              className={clsx(
                                css.settingsProviderOption,
                                hovered && css.settingsProviderOptionActive,
                              )}
                              key={group.id}
                              title={group.name}
                              onMouseEnter={(event) => { showProviderModels(group.id, event.currentTarget) }}
                              onFocus={(event) => { showProviderModels(group.id, event.currentTarget) }}
                              onClick={(event) => { showProviderModels(group.id, event.currentTarget) }}
                            >
                              <span className={css.optionCopy}>
                                <span className={css.modelName}>{group.name}</span>
                                <span className={css.description}>
                                  {t('provider.models', { count: matchedModels })}
                                </span>
                              </span>
                              <IconChevronRightOutline14 className={css.settingsRowIcon} />
                            </button>
                          )
                        })}
                        {state.status === 'ready' && visibleGroups.length === 0 && (
                          <div className={css.empty}>{t('empty.providers')}</div>
                        )}
                      </div>
                      {hoveredProvider !== undefined && (
                        <div
                          ref={modelFlyoutRef}
                          className={clsx(css.settingsFlyout, css.settingsModelFlyout)}
                          style={flyoutStyle(modelFlyoutPosition)}
                          role="menu"
                          aria-label={t('provider.modelsFor', { provider: hoveredProvider.name })}
                          onMouseEnter={cancelSettingsFlyoutClose}
                          onMouseLeave={() => { scheduleSettingsFlyoutClose('provider') }}
                        >
                          <div className={css.settingsFlyoutTitle}>{hoveredProvider.name}</div>
                          <div className={clsx(css.settingsFlyoutList, 'scrollable')}>
                            {visibleHoveredProviderChoices.map((choice) => {
                              const modelSelected = state.current?.provider === choice.group.id
                                && state.current.model === choice.model.id
                              return (
                                <button
                                  ref={itemRef()}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={modelSelected}
                                  className={clsx(css.option, modelSelected && css.selected)}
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
                                    {modelSelected ? <IconCheckOutline16 /> : null}
                                  </span>
                                </button>
                              )
                            })}
                            {state.status === 'ready' && visibleHoveredProviderChoices.length === 0 && (
                              <div className={css.empty}>{t('empty.models')}</div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div
                  ref={serviceTierRowRef}
                  className={css.settingsRowWrap}
                  onMouseEnter={() => { openSettingsFlyout('serviceTier') }}
                  onMouseLeave={() => { scheduleSettingsFlyoutClose('serviceTier') }}
                >
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={settingsSection === 'serviceTier'}
                    className={clsx(css.settingsRow, settingsSection === 'serviceTier' && css.settingsRowActive)}
                    disabled={serviceTierChoices.length === 0}
                    onFocus={() => { openSettingsFlyout('serviceTier') }}
                    onClick={() => {
                      if (settingsSection === 'serviceTier') dismissSettingsFlyouts()
                      else openSettingsFlyout('serviceTier')
                    }}
                  >
                    <span className={css.settingsRowCopy}>
                      <span className={css.settingsRowLabel}>{t('settings.serviceTier')}</span>
                      <span className={css.settingsRowValue}>{serviceTierLabelValue ?? t('settings.unavailable')}</span>
                    </span>
                    <IconChevronRightOutline14 className={css.settingsRowIcon} />
                  </button>

                  {settingsSection === 'serviceTier' && (
                    <div
                      ref={serviceTierFlyoutRef}
                      className={clsx(css.settingsFlyout, css.settingsServiceTierFlyout)}
                      style={flyoutStyle(serviceTierFlyoutPosition)}
                      role="menu"
                      aria-label={t('settings.serviceTier')}
                      onMouseEnter={cancelSettingsFlyoutClose}
                      onMouseLeave={() => { scheduleSettingsFlyoutClose('serviceTier') }}
                    >
                      <div className={css.settingsFlyoutTitle}>{t('settings.serviceTier')}</div>
                      <div className={clsx(css.settingsFlyoutList, 'scrollable')}>
                        {serviceTierChoices.map((choice) => {
                          const selected = effectiveServiceTier === choice.tier
                          return (
                            <button
                              ref={itemRef()}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              className={clsx(css.settingsServiceTierOption, selected && css.serviceTierSelected)}
                              key={choice.key}
                              title={choice.description ?? choice.label}
                              disabled={busy}
                              onClick={() => { chooseServiceTier(choice.tier) }}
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
                      </div>
                    </div>
                  )}
                </div>

                <div
                  ref={effortRowRef}
                  className={css.settingsRowWrap}
                  onMouseEnter={() => { openSettingsFlyout('effort') }}
                  onMouseLeave={() => { scheduleSettingsFlyoutClose('effort') }}
                >
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={settingsSection === 'effort'}
                    className={clsx(css.settingsRow, settingsSection === 'effort' && css.settingsRowActive)}
                    disabled={effortChoices.length === 0}
                    onFocus={() => { openSettingsFlyout('effort') }}
                    onClick={() => {
                      if (settingsSection === 'effort') dismissSettingsFlyouts()
                      else openSettingsFlyout('effort')
                    }}
                  >
                    <span className={css.settingsRowCopy}>
                      <span className={css.settingsRowLabel}>{t('settings.effort')}</span>
                      <span className={css.settingsRowValue}>{effortLabel ?? t('settings.unavailable')}</span>
                    </span>
                    <IconChevronRightOutline14 className={css.settingsRowIcon} />
                  </button>

                  {settingsSection === 'effort' && (
                    <div
                      ref={effortFlyoutRef}
                      className={clsx(css.settingsFlyout, css.settingsEffortFlyout)}
                      style={flyoutStyle(effortFlyoutPosition)}
                      role="menu"
                      aria-label={t('settings.effort')}
                      onMouseEnter={cancelSettingsFlyoutClose}
                      onMouseLeave={() => { scheduleSettingsFlyoutClose('effort') }}
                    >
                      <div className={css.settingsFlyoutTitle}>{t('settings.effort')}</div>
                      <div className={clsx(css.settingsFlyoutList, 'scrollable')}>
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
                    </div>
                  )}
                </div>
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
