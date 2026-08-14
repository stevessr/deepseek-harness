/** Staged browser form for the optional llm-retry fallback policy. */

import type { SettingsScope, SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { NormalRetryPolicyConfig, RetryPolicyConfig } from '@deepseek-ai/dsh-llm'
import type { CardActions, CardFieldState, CardShell } from './card-form.ts'

/** Namespace of the agent-loop retry executor. */
export const RETRY_NS = 'llm-retry'

/** Keys rendered by the retry card. */
export type RetryField = 'mode' | 'maxRetries' | 'retryableCodes' | 'initialDelayMs' | 'maxDelayMs' | 'jitterRatio'

/** Settings section owned by the retry executor. */
export interface RetrySettings {
  /** Optional fallback used only when no provider policy reaches the loop. */
  retryPolicy?: RetryPolicyConfig
}

/** Snapshot rendered by {@link RetryCard}. */
export interface RetryCardState extends CardShell {
  /** Retry mode. */
  mode: CardFieldState
  /** Normal-mode retry count. */
  maxRetries: CardFieldState
  /** Comma-separated normal-mode failure codes. */
  retryableCodes: CardFieldState
  /** Initial backoff delay. */
  initialDelayMs: CardFieldState
  /** Maximum backoff delay. */
  maxDelayMs: CardFieldState
  /** Jitter ratio. */
  jitterRatio: CardFieldState
}

/** Face injected into the retry card slot. */
export interface RetryCardFace extends CardActions {
  hooks: {
    /** Snapshot consumed by the renderer. */
    retryCard: SnapshotStore<RetryCardState>
  }
}

const FIELDS: readonly RetryField[] = [
  'mode', 'maxRetries', 'retryableCodes', 'initialDelayMs', 'maxDelayMs', 'jitterRatio',
]
const POLICY_KEYS = new Set(['mode', 'maxRetries', 'retryableCodes', 'backoff'])
const ALWAYS_POLICY_KEYS = new Set(['mode', 'backoff'])
const BACKOFF_KEYS = new Set(['initialDelayMs', 'maxDelayMs', 'jitterRatio'])
const MAX_TIMER_DELAY_MS = 2_147_483_647
const DEFAULT_INITIAL_DELAY_MS = 500
const DEFAULT_MAX_DELAY_MS = 10_000

/** Controller implementing staged retry-policy writes. */
export class RetryCardController {
  private readonly staged = new Map<RetryField, string>()
  private readonly cleared = new Set<RetryField>()
  private readonly store: SnapshotStore<RetryCardState>
  private saving = false
  private failed = false

  /** @param scope - the client settings scope for `llm-retry`. */
  constructor(private readonly scope: SettingsScope<RetrySettings>) {
    this.store = createSnapshotStore(this.projection())
    scope.subscribe(() => { this.store.set(this.projection()) })
  }

  /**
   * Return the card controls and current-state hook.
   * @returns the injected card face.
   */
  inject(): RetryCardFace {
    return {
      hooks: { retryCard: this.store },
      edit: (field, text) => {
        if (!FIELDS.includes(field as RetryField)) throw new Error(`retry card has no field ${field}`)
        const key = field as RetryField
        this.staged.set(key, text)
        this.cleared.delete(key)
        this.failed = false
        this.store.set(this.projection())
      },
      resetField: (field) => {
        if (!FIELDS.includes(field as RetryField)) throw new Error(`retry card has no field ${field}`)
        const key = field as RetryField
        const base = retryPolicyFromSection(this.scope.getSnapshot().base)
        const text = formatField(key, base)
        this.staged.set(key, text)
        this.cleared.add(key)
        this.failed = false
        this.store.set(this.projection())
      },
      save: () => { void this.save() },
      discard: () => {
        this.staged.clear()
        this.cleared.clear()
        this.failed = false
        this.store.set(this.projection())
      },
    }
  }

  private projection(): RetryCardState {
    const snapshot = this.scope.getSnapshot()
    const policy = policyOf(snapshot.value?.retryPolicy)
    const fields = {
      mode: this.field('mode', policy),
      maxRetries: this.field('maxRetries', policy),
      retryableCodes: this.field('retryableCodes', policy),
      initialDelayMs: this.field('initialDelayMs', policy),
      maxDelayMs: this.field('maxDelayMs', policy),
      jitterRatio: this.field('jitterRatio', policy),
    }
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: this.staged.size > 0,
      invalid: FIELDS.some(field => fields[field].invalid)
        || !validPolicy(buildPolicy(policy, this.staged, this.cleared)),
      saving: this.saving,
      failed: this.failed,
      ...fields,
    }
  }

  private field(field: RetryField, policy: RetryPolicyConfig | undefined): CardFieldState {
    const staged = this.staged.get(field)
    const text = staged ?? formatField(field, policy)
    const overridden = staged !== undefined
      ? !this.cleared.has(field)
      : hasOwnKey(this.scope.getSnapshot().user, 'retryPolicy')
    return {
      text,
      overridden,
      invalid: staged !== undefined && !validField(field, text),
    }
  }

  private async save(): Promise<void> {
    const snapshot = this.scope.getSnapshot()
    if (this.saving || snapshot.status !== 'ready' || !snapshot.writable || this.projection().invalid) return
    this.saving = true
    this.failed = false
    this.store.set(this.projection())
    try {
      const policy = buildPolicy(policyOf(snapshot.value?.retryPolicy), this.staged, this.cleared)
      if (policy === undefined) await this.scope.unset('retryPolicy')
      else await this.scope.set('retryPolicy', policy)
      this.staged.clear()
      this.cleared.clear()
    } catch {
      this.failed = true
    } finally {
      this.saving = false
      this.store.set(this.projection())
    }
  }
}

function policyOf(value: unknown): RetryPolicyConfig | undefined {
  return validPolicy(value) ? structuredClone(value) : undefined
}

function hasOwnKey(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, key)
}

function retryPolicyFromSection(value: unknown): RetryPolicyConfig | undefined {
  if (value === undefined || typeof value !== 'object' || value === null || !('retryPolicy' in value)) return undefined
  return policyOf(value.retryPolicy)
}

function formatField(field: RetryField, policy: RetryPolicyConfig | undefined): string {
  if (policy === undefined) return ''
  if (field === 'mode') return policy.mode
  if (field === 'maxRetries') return policy.mode === 'normal' && policy.maxRetries !== undefined ? String(policy.maxRetries) : ''
  if (field === 'retryableCodes') return policy.mode === 'normal' && policy.retryableCodes !== undefined ? policy.retryableCodes.join(', ') : ''
  const value = policy.backoff?.[field]
  return value === undefined ? '' : String(value)
}

function validField(field: RetryField, text: string): boolean {
  const trimmed = text.trim()
  if (field === 'mode') return trimmed === '' || trimmed === 'normal' || trimmed === 'always'
  if (field === 'retryableCodes') return trimmed === '' || trimmed.split(',').every(code => /^[A-Z0-9_]+$/.test(code.trim()))
  if (trimmed === '') return true
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) return false
  if (field === 'maxRetries') return Number.isSafeInteger(value)
  if (field === 'initialDelayMs' || field === 'maxDelayMs') return value > 0
  return value <= 1
}

function validPolicy(value: unknown): value is RetryPolicyConfig | undefined {
  if (value === undefined) return true
  if (!isRecord(value) || (value.mode !== 'normal' && value.mode !== 'always')) return false
  const allowed = value.mode === 'normal' ? POLICY_KEYS : ALWAYS_POLICY_KEYS
  if (Object.keys(value).some(key => !allowed.has(key))) return false
  if (value.mode === 'normal') {
    if (value.maxRetries !== undefined && (!Number.isSafeInteger(value.maxRetries) || Number(value.maxRetries) < 0)) return false
    if (value.retryableCodes !== undefined) {
      if (!Array.isArray(value.retryableCodes) || value.retryableCodes.length === 0) return false
      if (value.retryableCodes.some(code => typeof code !== 'string' || code.length === 0)) return false
      if (new Set(value.retryableCodes).size !== value.retryableCodes.length) return false
    }
  }
  return validBackoff(value.backoff)
}

function validBackoff(value: unknown): boolean {
  if (value === undefined) return true
  if (!isRecord(value) || Object.keys(value).some(key => !BACKOFF_KEYS.has(key))) return false
  const initialDelayMs = value.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS
  const maxDelayMs = value.maxDelayMs ?? DEFAULT_MAX_DELAY_MS
  const jitterRatio = value.jitterRatio ?? 0.1
  return finiteWithin(initialDelayMs, 0, MAX_TIMER_DELAY_MS, false)
    && finiteWithin(maxDelayMs, 0, MAX_TIMER_DELAY_MS, false)
    && Number(initialDelayMs) <= Number(maxDelayMs)
    && finiteWithin(jitterRatio, 0, 1, true)
}

function finiteWithin(value: unknown, min: number, max: number, includeMin: boolean): boolean {
  return typeof value === 'number'
    && Number.isFinite(value)
    && (includeMin ? value >= min : value > min)
    && value <= max
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function buildPolicy(
  source: RetryPolicyConfig | undefined,
  staged: ReadonlyMap<RetryField, string>,
  cleared: ReadonlySet<RetryField>,
): RetryPolicyConfig | undefined {
  const read = (field: RetryField): string | undefined => staged.has(field) ? staged.get(field) : formatField(field, source)
  const mode = read('mode')?.trim()
  if (mode === undefined || mode === '') return undefined
  if (mode !== 'normal' && mode !== 'always') return undefined
  const backoff = { ...source?.backoff }
  const initialDelayMs = numberOf(read('initialDelayMs'))
  const maxDelayMs = numberOf(read('maxDelayMs'))
  const jitterRatio = numberOf(read('jitterRatio'))
  if (cleared.has('initialDelayMs')) delete backoff.initialDelayMs
  else if (initialDelayMs !== undefined) backoff.initialDelayMs = initialDelayMs
  if (cleared.has('maxDelayMs')) delete backoff.maxDelayMs
  else if (maxDelayMs !== undefined) backoff.maxDelayMs = maxDelayMs
  if (cleared.has('jitterRatio')) delete backoff.jitterRatio
  else if (jitterRatio !== undefined) backoff.jitterRatio = jitterRatio
  if (mode === 'always') return { mode: 'always', backoff }
  const codes = read('retryableCodes')?.trim()
  const maxRetries = numberOf(read('maxRetries'))
  const result: NormalRetryPolicyConfig = { mode: 'normal', backoff }
  if (maxRetries !== undefined) result.maxRetries = maxRetries
  if (codes !== undefined && codes !== '' && !cleared.has('retryableCodes')) {
    result.retryableCodes = codes.split(',').map(code => code.trim())
  }
  return result
}

function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined
  const parsed = Number(value.trim())
  return Number.isFinite(parsed) ? parsed : undefined
}
