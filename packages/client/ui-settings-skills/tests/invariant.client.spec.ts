import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import * as Invariant from '@deepseek-ai/dsh-client-ui-settings-skills/invariant'

describe('ui-settings-skills invariant companion', () => {
  it('declares its package name and keeps the node half inert', async () => {
    const ctx = new Context()
    const register = { register: () => () => {} }
    ctx.provide('invariants', register as never)
    await expect(Invariant.apply(ctx)).resolves.toBeTypeOf('function')
    const { apply } = await import('../src/index.ts')
    apply()
    await ctx.fiber.dispose()
  })
})
