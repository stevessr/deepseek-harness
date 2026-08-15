/** Staged skills settings controller: grouped inventory plus per-skill mode writes. */

import { createSnapshotStore, type SettingsScope, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  SkillManagerClearResult,
  SkillManagerInventory,
  SkillManagerMode,
} from '@deepseek-ai/dsh-api-remotes/client'

/** Settings section stored by the Host skill-manager plugin. */
export interface SkillManagerSettingsDocument {
  entries?: Record<string, SkillManagerMode>
}

/** Inventory load state rendered by the section. */
export type SkillInventoryState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly value: SkillManagerInventory }

/** Snapshot rendered by the Skills settings section. */
export interface SkillsSettingsState {
  available: boolean
  writable: boolean
  inventory: SkillInventoryState
  modes: Record<string, SkillManagerMode>
  saving: boolean
  failed: boolean
  /** Whether one stale-override cleanup request is in flight. */
  clearing: boolean
  /** Whether the last stale-override cleanup request failed. */
  clearFailed: boolean
}

/** Browser actions and reactive hook exposed to the settings component. */
export interface SkillsSettingsFace {
  hooks: { skillSettings: SnapshotStore<SkillsSettingsState> }
  load: () => void
  setMode: (id: string, mode: SkillManagerMode) => void
  /** Remove persisted overrides whose keys match no discovered skill. */
  clearOrphans: () => void
}

/** Remote face this controller consumes from the generated skill-manager namespace. */
export interface SkillInventoryRemote {
  inventory: () => Promise<
    | { readonly ok: true; readonly value: SkillManagerInventory }
    | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
  >
  clearOrphanedEntries: () => Promise<
    | { readonly ok: true; readonly value: SkillManagerClearResult }
    | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }
  >
}

function cloneEntries(value: unknown): Record<string, SkillManagerMode> {
  if (typeof value !== 'object' || value === null) return {}
  const entries = (value as { entries?: unknown }).entries
  if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) return {}
  return Object.fromEntries(
    Object.entries(entries).filter(([, mode]) => isMode(mode)),
  )
}

function isMode(value: unknown): value is SkillManagerMode {
  return value === 'default'
    || value === 'name'
    || value === 'original'
    || value === 'disabled'
    || value === 'hidden'
}

/**
 * Controller combining the grouped inventory Remote with the settings namespace.
 */
export class SkillsSettingsController {
  private readonly store: SnapshotStore<SkillsSettingsState>
  /** Stable face so component effect dependencies keep their identity between renders. */
  private readonly face: SkillsSettingsFace
  private inventory: SkillInventoryState = { status: 'loading' }
  private modes: Record<string, SkillManagerMode>
  private loadGeneration = 0
  private saving = false
  private failed = false
  private clearing = false
  private clearFailed = false

  constructor(
    private readonly scope: SettingsScope<SkillManagerSettingsDocument>,
    private readonly remote: SkillInventoryRemote,
  ) {
    this.modes = cloneEntries(scope.getSnapshot().value)
    this.store = createSnapshotStore(this.projection())
    this.face = {
      hooks: { skillSettings: this.store },
      load: () => { this.load() },
      setMode: (id, mode) => { void this.setMode(id, mode) },
      clearOrphans: () => { void this.clearOrphans() },
    }
    scope.subscribe(() => {
      this.modes = cloneEntries(scope.getSnapshot().value)
      this.store.set(this.projection())
    })
  }

  /**
   * Return the face consumed by the pure settings component. The inventory
   * loads when the section mounts, so every visit re-reads skills on disk.
   * @returns browser actions and the reactive snapshot hook.
   */
  inject(): SkillsSettingsFace {
    return this.face
  }

  private load(): void {
    const generation = ++this.loadGeneration
    this.inventory = { status: 'loading' }
    this.store.set(this.projection())
    void Promise.resolve().then(() => this.remote.inventory()).then(
      (result) => {
        // A newer load supersedes this one; keep only the latest response.
        if (generation !== this.loadGeneration) return
        this.inventory = result.ok
          ? { status: 'ready', value: result.value }
          : { status: 'error' }
        this.store.set(this.projection())
      },
      () => {
        if (generation !== this.loadGeneration) return
        this.inventory = { status: 'error' }
        this.store.set(this.projection())
      },
    )
  }

  private async setMode(id: string, mode: SkillManagerMode): Promise<void> {
    if (this.saving) return
    const snapshot = this.scope.getSnapshot()
    if (snapshot.status !== 'ready' || !snapshot.writable) return
    const entries = { ...this.modes }
    if (mode === 'original') Reflect.deleteProperty(entries, id)
    else entries[id] = mode
    this.saving = true
    this.failed = false
    this.store.set(this.projection())
    try {
      await this.scope.set('entries', entries)
    } catch {
      this.failed = true
    } finally {
      this.saving = false
      this.store.set(this.projection())
    }
  }

  private async clearOrphans(): Promise<void> {
    if (this.clearing) return
    const snapshot = this.scope.getSnapshot()
    if (snapshot.status !== 'ready' || !snapshot.writable) return
    this.clearing = true
    this.clearFailed = false
    this.store.set(this.projection())
    try {
      const result = await this.remote.clearOrphanedEntries()
      if (!result.ok) throw new Error(result.error.code)
      // The host removed the keys through the settings namespace, so the scope
      // subscription has already refreshed modes; reload the inventory to
      // drop the stale rows from the view.
      this.load()
    } catch (_cleanupFailure) {
      this.clearFailed = true
    } finally {
      this.clearing = false
      this.store.set(this.projection())
    }
  }

  private projection(): SkillsSettingsState {
    const snapshot = this.scope.getSnapshot()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      inventory: this.inventory,
      modes: this.modes,
      saving: this.saving,
      failed: this.failed,
      clearing: this.clearing,
      clearFailed: this.clearFailed,
    }
  }
}
