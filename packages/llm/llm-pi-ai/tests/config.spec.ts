import { describe, expect, it } from 'vitest'
import { assertServiceable, Config, resolveProfiles } from '../src/config.ts'

/** Validate one hand-declared route, with the caller's fields layered onto it. */
const routeWith = (profile: Record<string, unknown>): (() => unknown) =>
  () => Config({
    providers: {
      'acme-gateway': {
        api: 'openai-completions',
        baseURL: 'https://acme.test',
        models: [{ id: 'm' }],
        ...profile,
      },
    },
  })

/** Validate that route with the caller's fields on its single model entry. */
const configWith = (model: Record<string, unknown>): (() => unknown) =>
  routeWith({ models: [{ id: 'm', ...model }] })

describe('reasoning schema boundary', () => {
  it('rejects a level pi-ai does not know at the write that produced it', () => {
    expect(configWith({ reasoningEfforts: { ultra: 'x' } })).toThrow(/"off"/)
    expect(configWith({ reasoningEfforts: { high: 42 } })).toThrow()
  })

  it('keeps false distinguishable from an absent declaration', () => {
    type Materialized = { providers: Record<string, { models?: { reasoningEfforts?: unknown }[] }> }
    const withFalse = configWith({ reasoningEfforts: false })() as Materialized
    expect(withFalse.providers['acme-gateway']?.models?.[0]?.reasoningEfforts).toBe(false)
    const absent = configWith({})() as Materialized
    expect(absent.providers['acme-gateway']?.models?.[0]?.reasoningEfforts).toBeUndefined()
  })

  it('rejects a thinking format outside the offered set', () => {
    expect(configWith({ compat: { thinkingFormat: 'quantum' } })).toThrow(/expected/)
  })
})

describe('service-tier schema and resolution', () => {
  it('materializes provider shorthand with the standard default', () => {
    const resolved = resolveProfiles({
      'acme-gateway': {
        api: 'openai-completions',
        baseURL: 'https://acme.test',
        serviceTiers: true,
        models: [{ id: 'm' }],
      },
    }).get('acme-gateway')
    expect(resolved?.serviceTiers).toEqual({
      tiers: [
        { id: 'standard', wire: 'standard' },
        { id: 'fast', wire: 'fast' },
        { id: 'ultrafast', wire: 'ultrafast' },
      ],
      defaultTier: 'standard',
    })
    expect(resolved?.modelServiceTiers.get('m')).toEqual(resolved?.serviceTiers)
  })

  it('lets a model replace or disable the provider capability', () => {
    const resolved = resolveProfiles({
      'acme-gateway': {
        api: 'openai-completions',
        baseURL: 'https://acme.test',
        serviceTiers: { standard: 'default-wire', fast: 'fast-wire' },
        models: [
          { id: 'inherited' },
          { id: 'custom', serviceTiers: { economy: 'economy-wire' } },
          { id: 'disabled', serviceTiers: false },
        ],
      },
    }).get('acme-gateway')
    expect(resolved?.modelServiceTiers.get('inherited')).toEqual(resolved?.serviceTiers)
    expect(resolved?.modelServiceTiers.get('custom')).toEqual({
      tiers: [{ id: 'economy', wire: 'economy-wire' }],
    })
    expect(resolved?.modelServiceTiers.has('disabled')).toBe(false)
  })

  it('keeps omitted and false service-tier declarations distinct at the schema boundary', () => {
    type Materialized = { providers: Record<string, { serviceTiers?: unknown; models?: { serviceTiers?: unknown }[] }> }
    expect((routeWith({})() as Materialized).providers['acme-gateway']?.serviceTiers).toBeUndefined()
    expect((routeWith({ serviceTiers: false })() as Materialized).providers['acme-gateway']?.serviceTiers).toBe(false)
    expect((configWith({ serviceTiers: false })() as Materialized).providers['acme-gateway']?.models?.[0]?.serviceTiers).toBe(false)
  })

  it('rejects an undeclared service-tier default', () => {
    expect(() => resolveProfiles({
      'acme-gateway': {
        api: 'openai-completions',
        baseURL: 'https://acme.test',
        serviceTiers: ['fast'],
        serviceTierDefault: 'standard',
        models: [{ id: 'm' }],
      },
    })).toThrow(/serviceTierDefault.*standard.*not declared/)
  })
})

describe('modality schema boundary', () => {
  it('rejects a modality pi-ai does not know, at either level', () => {
    expect(configWith({ input: ['audio'] })).toThrow(/expected/)
    expect(routeWith({ defaultInput: ['text', 'audio'] })).toThrow(/expected/)
  })

  it('refuses a route whose models could accept nothing', () => {
    // The pair the settings seam runs: the schema accepts the empty list as
    // well-typed, and the namespace validator is what refuses it. Asserting
    // only the schema would report this route as writable.
    expect(routeWith({ defaultInput: [] })).not.toThrow()
    expect(() => { assertServiceable(routeWith({ defaultInput: [] })() as Config) })
      .toThrow(/defaultInput must name at least one modality/)
  })

  type Materialized = {
    providers: Record<string, { defaultInput?: unknown; models?: { input?: unknown }[] }>
  }

  it('materializes an absent entry list as empty and an absent route list as text', () => {
    // The empty-list inheritance rule exists because of exactly this: an entry
    // that declares nothing reaches resolution as `[]`, not as `undefined`.
    const absent = configWith({})() as Materialized
    expect(absent.providers['acme-gateway']?.models?.[0]?.input).toEqual([])
    expect(absent.providers['acme-gateway']?.defaultInput).toEqual(['text'])
  })
})
