/** The shell card's staged form over the `bash` settings namespace. */

import type { SettingsScope, SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import {
  CardForm, numberField, shellPathArrayField, textField, type CardActions, type CardFieldState, type CardShell,
  type ShellPathSetting,
} from './card-form.ts'

/**
 * Namespace of the shell capability. Spelled here rather than imported: a
 * client package must not depend on a Host package, and the executor families
 * that own it spell the same value.
 */
export const SHELL_NS = 'shell'

/** The shell fields this card edits — a subset of the served schema by design. */
export interface BashSettings {
  /** Foreground command timeout in milliseconds. */
  timeoutMs?: number
  /** Per-stream in-memory output cap in bytes. */
  maxOutputBytes?: number
  /** Shell execution-object id or custom path selected by the user. */
  defaultShell?: string
  /** Additional executable paths with explicit completion grammars. */
  shellPaths?: ShellPathSetting[]
  /** True when the composed provider serves POSIX shell selection controls. */
  shellSelection?: boolean
}

/** What the shell card renders. */
export interface BashCardState extends CardShell {
  /** Command timeout in milliseconds. */
  timeoutMs: CardFieldState
  /** Per-stream output cap in bytes. */
  maxOutputBytes: CardFieldState
  /** Selected shell execution-object id or path. */
  defaultShell: CardFieldState
  /** Custom executable paths and grammars staged by the card. */
  shellPaths: CardFieldState
  /** Whether the composed provider serves POSIX shell selection controls. */
  shellSelection: boolean
}

/** The registration-side face the shell card's slot entry injects. */
export interface BashCardFace extends CardActions {
  hooks: {
    /** Card snapshot bound by the renderer as useBashCard. */
    bashCard: SnapshotStore<BashCardState>
  }
}

/** Bridges the `bash` scope onto the shell card's staged form. */
export class BashCardController {
  private readonly form: CardForm<BashSettings>
  private readonly scope: SettingsScope<BashSettings>
  private readonly store: SnapshotStore<BashCardState>

  /** @param scope - the bound settings scope for the `bash` namespace. */
  constructor(scope: SettingsScope<BashSettings>) {
    this.scope = scope
    this.form = new CardForm(scope, [
      numberField('timeoutMs'),
      numberField('maxOutputBytes'),
      textField('defaultShell'),
      shellPathArrayField('shellPaths'),
    ])
    this.store = this.form.bind(() => this.projection())
  }

  private projection(): BashCardState {
    return {
      ...this.form.shell(),
      timeoutMs: this.form.field('timeoutMs'),
      maxOutputBytes: this.form.field('maxOutputBytes'),
      defaultShell: this.form.field('defaultShell'),
      shellPaths: this.form.field('shellPaths'),
      shellSelection: this.scope.getSnapshot().value?.shellSelection === true,
    }
  }

  /**
   * Build the face the card's slot registration injects.
   * @returns the card's snapshot and its form actions.
   */
  inject(): BashCardFace {
    return { hooks: { bashCard: this.store }, ...this.form.actions() }
  }
}
