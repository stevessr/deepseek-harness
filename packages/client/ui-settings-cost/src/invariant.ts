/**
 * Package-owned invariant companion for @deepseek-ai/dsh-client-ui-settings-cost.
 * @module @deepseek-ai/dsh-client-ui-settings-cost/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-settings-cost'

/** Cordis companion plugin name. */
export const name = 'ui-settings-cost-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the package owns one settings-section registration
 * (slot-registry presence and disposal ride the slot ledger, whose own
 * invariant covers registrations) and a page store whose snapshots are
 * whole wire values parsed by the carrier's per-method schemas — the cost
 * domain's zod tables own the data relations this page displays.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
