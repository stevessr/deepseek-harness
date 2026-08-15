/**
 * Package-owned invariant companion for @deepseek-ai/dsh-cost.
 * @module @deepseek-ai/dsh-cost/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-cost'

/** Cordis companion plugin name. */
export const name = 'cost-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the package owns a pure projection fold whose wire
 * payload (per-model totals plus per-day splits) is schema-validated by the
 * projection registry at every snapshot and change-feed emission, a pure
 * price-resolution and calendar-bucketing pipeline covered by unit specs,
 * and one catalog cache file written only through an atomic replace after a
 * parse the same ingestion validates on read. The event relations the fold
 * relies on (assistant/message carrying the committed step's usage) are
 * owned and runtime-checked by the agent loop and the session surface, not
 * here.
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
