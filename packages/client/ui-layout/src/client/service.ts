/**
 * LayoutController: the cross-plugin panel-action face behind ctx.layout.
 * Panel geometry itself lives in the root entry's layout store (stores.ts);
 * the current-session selection lives with the runtime sessions service, and
 * the per-session active view dissolved into ui-conversation's session store
 * (its only consumer). What remains here is the contract other plugins'
 * apply worlds reach for panel transitions (sidebar toggle from ui-sidebar,
 * details open/close from ui-conversation) — writes stay inside the store's
 * declared action set, delivered as the registration's bound actions.
 */
import type { BoundActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { createLayoutStore } from './stores.ts'

/** The layout store's bound action set (framework-baked, draft params peeled). */
export type PanelActions = BoundActions<ReturnType<typeof createLayoutStore>>

/** Severity used by frame-wide transient notifications. */
export type NotificationKind = 'info' | 'success' | 'warning' | 'error'

/** One queued WebUI notification. */
export interface UiNotification {
  /** Monotonic process-local identity used by the renderer to dismiss one item. */
  readonly id: number
  /** Visual severity tier. */
  readonly kind: NotificationKind
  /** Already-localized notification text. */
  readonly text: string
}

/**
 * Frame-wide notification face. Producers enqueue localized text; AppFrame
 * owns the transient Toast lifecycle and removes each item after it fades.
 */
export interface INotificationCenter {
  /** Read the immutable queue snapshot. */
  getSnapshot(): readonly UiNotification[]
  /** Subscribe to queue changes and return the disposer. */
  subscribe(listener: () => void): () => void
  /** Add one localized notification to the queue. */
  notify(kind: NotificationKind, text: string): void
  /** Remove one queue item after its Toast lifecycle completes. */
  dismiss(id: number): void
}

/** In-memory notification queue shared by the shell and feature plugins. */
export class NotificationCenter implements INotificationCenter {
  #nextId = 0
  #snapshot: readonly UiNotification[] = []
  #listeners = new Set<() => void>()

  /** Read the immutable queue snapshot. */
  getSnapshot(): readonly UiNotification[] {
    return this.#snapshot
  }

  /** Subscribe to queue changes and return the disposer. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  /** Add one localized notification to the queue. */
  notify(kind: NotificationKind, text: string): void {
    const notification: UiNotification = Object.freeze({ id: ++this.#nextId, kind, text })
    this.#snapshot = Object.freeze([...this.#snapshot, notification])
    this.#publish()
  }

  /** Remove one queue item after its Toast lifecycle completes. */
  dismiss(id: number): void {
    const next = this.#snapshot.filter(notification => notification.id !== id)
    if (next.length === this.#snapshot.length) return
    this.#snapshot = Object.freeze(next)
    this.#publish()
  }

  /** Release listeners and queued items when the layout fiber is disposed. */
  dispose(): void {
    this.#snapshot = Object.freeze([])
    this.#listeners.clear()
  }

  #publish(): void {
    for (const listener of this.#listeners) listener()
  }
}

/**
 * The outward layout face (`ctx.layout`): the panel transitions other
 * plugins may trigger — and exactly what a test fake must supply. The
 * attachPanels wiring hook stays on the concrete class (root-entry assembly
 * only).
 */
export interface ILayout {
  /** Toggle the sidebar panel (closed ⟷ contract default width). */
  toggleSidebar(): void
  /** Open the details panel (no-op when already open). */
  openDetails(): void
  /** Close the details panel. */
  closeDetails(): void
}

/** Cross-plugin panel-action face (ctx.layout). */
export class LayoutController implements ILayout {
  #panels: PanelActions | undefined

  /**
   * Adopt the root entry's bound store actions. Called from the root
   * registration's inject hook (a sanctioned assembly side effect), so the
   * face is live from the entry's first render; on entry re-register the
   * fresh actions overwrite the stale set.
   * @param actions - bound actions of the entry's layout store instance.
   */
  attachPanels(actions: PanelActions): void {
    this.#panels = actions
  }

  /** Toggle the sidebar panel (closed ⟷ contract default width). */
  toggleSidebar(): void {
    this.#require().toggleSidebar()
  }

  /** Open the details panel (no-op when already open). */
  openDetails(): void {
    this.#require().openDetails()
  }

  /** Close the details panel. */
  closeDetails(): void {
    this.#require().closeDetails()
  }

  #require(): PanelActions {
    // Callers are UI gestures, which cannot fire before the root entry
    // rendered (the inject hook runs in its first render) — reaching this
    // unwired is a boot-order bug, not a race to tolerate.
    if (this.#panels === undefined) throw new Error('layout: panel actions not wired (root entry not mounted)')
    return this.#panels
  }
}
