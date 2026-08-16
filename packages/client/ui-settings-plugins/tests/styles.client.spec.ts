/** MCP OAuth banner stylesheet contract for the shared light and dark themes. */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/McpOAuthBanner.module.css', import.meta.url)), 'utf8')
const themePath = fileURLToPath(new URL('../../ui-theme/src/styles/', import.meta.url))
const theme = readdirSync(themePath)
  .filter(name => name.endsWith('.css'))
  .map(name => readFileSync(`${themePath}/${name}`, 'utf8'))
  .join('\n')

/** Read one top-level rule from the stylesheet. */
function block(selector: string): string {
  const match = new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{([^{}]*)\\}`, 'm').exec(css)
  if (match === null) throw new Error(`McpOAuthBanner.module.css has no \`${selector}\` rule`)
  return match[1] ?? ''
}

describe('McpOAuthBanner theme styles', () => {
  it('uses warning surfaces and labels from the shared theme', () => {
    expect(block('.row')).toContain('border: 1px solid var(--dsw-alias-state-warn-secondary)')
    expect(block('.row')).toContain('background: var(--dsw-alias-state-warn-tertiary)')
    expect(block('.row')).toContain('color: var(--dsw-alias-label-primary)')
    expect(block('.action')).toContain('color: var(--dsw-alias-state-warn-label)')
    expect(css).not.toContain('--dsw-alias-button-contrast-fill')
    expect(css).not.toContain('--dsw-alias-label-primary-inverted')
  })

  it('references only variables declared by the shared theme', () => {
    const names = [...css.matchAll(/var\((--(?:dsw|dsh|ds)-[a-z0-9-]+)/g)].map(match => match[1])
    const undeclared = [...new Set(names)].filter(name => !theme.includes(`  ${String(name)}:`))
    expect(undeclared).toEqual([])
  })

  it('keeps the stylesheet structurally balanced', () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect((bare.match(/\}/g) ?? []).length).toBe((bare.match(/\{/g) ?? []).length)
  })
})
