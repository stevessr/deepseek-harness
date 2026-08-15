/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-shell-bang`.
 * @module @deepseek-ai/dsh-shell-bang/invariant
 */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-shell-bang'

/** Cordis companion plugin name. */
export const name = 'shell-bang-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * The plugin owns the durable `command/run`/`command/done` pair it appends
 * for `!` commands and the pre-step rewrite contract; no independent event
 * sequence exists outside those command-package invariants.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
