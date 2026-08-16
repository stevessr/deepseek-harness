/**
 * Skills settings stylesheet contract, asserted against the CSS text on disk.
 * Theme aliases keep the page readable when the WebUI switches between light
 * and dark mode; an old or undeclared variable silently breaks that promise.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/SkillsSettingsSection.module.css', import.meta.url)), 'utf8')
const tokens = readdirSync(fileURLToPath(new URL('../../ui-theme/src/styles/', import.meta.url)))
  .filter(name => name.endsWith('.css'))
  .map(name => readFileSync(fileURLToPath(new URL(`../../ui-theme/src/styles/${name}`, import.meta.url)), 'utf8'))
  .join('\n')

/** Read one top-level rule from the stylesheet. */
function block(selector: string): string {
  const match = new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{([^{}]*)\\}`, 'm').exec(css)
  if (match === null) throw new Error(`SkillsSettingsSection.module.css has no \`${selector}\` rule`)
  return match[1] ?? ''
}

describe('SkillsSettingsSection theme styles', () => {
  it('uses only variables declared by the shared theme', () => {
    const named = [...css.matchAll(/var\((--(?:dsw|dsh|ds)-[a-z0-9-]+)/g)].map(match => match[1])
    const undeclared = [...new Set(named)].filter(name => !tokens.includes(`  ${String(name)}:`))
    expect(undeclared).toEqual([])
    expect(css).not.toContain('--dsh-color-')
    expect(css).not.toMatch(/var\(--(?:surface|text-|border|accent-strong)/)
  })

  it('uses settings surfaces and state-aware controls', () => {
    expect(block('.row')).toContain('background: var(--dsw-alias-bg-layer-3)')
    expect(block('.row')).toContain('border: 1px solid var(--dsw-alias-border-l2)')
    expect(block('.select')).toContain('background: var(--dsw-alias-bg-module-platform)')
    expect(block('.select')).toContain('border-radius: 18px')
    expect(block('.select')).toContain('border: none')
    expect(block('.retry')).toContain('background: var(--dsw-alias-button-primary-fill)')
    expect(block('.orphans')).toContain('background: var(--dsw-alias-state-warn-tertiary)')
  })

  it('keeps the stylesheet structurally balanced', () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect((bare.match(/\}/g) ?? []).length).toBe((bare.match(/\{/g) ?? []).length)
  })
})
