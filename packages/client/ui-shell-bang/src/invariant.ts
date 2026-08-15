/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-shell-bang`.
 * @module @deepseek-ai/dsh-client-ui-shell-bang/invariant
 */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-shell-bang'

/** Cordis companion plugin name. */
export const name = 'client-ui-shell-bang-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * The browser half registers one `!` trigger source and one overlay marker
 * as ordinary effects; no independent event sequence or mutable relation
 * needs invariant coverage.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
