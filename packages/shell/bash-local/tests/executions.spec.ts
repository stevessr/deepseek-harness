import { describe, expect, it } from 'vitest'
import {
  BUILTIN_SHELL_EXECUTIONS, completionToken, parseCompletionLines, parseFishCompletionLines, shellExecutions,
} from '../src/executions.ts'

describe('shell execution helpers', () => {
  it('merges custom paths with their explicit grammar while retaining built-in order', () => {
    const merged = shellExecutions([
      { path: '/bin/sh', syntax: 'dash' },
      { path: 'bash', syntax: 'zsh' },
    ])
    expect(merged.map(item => item.id)).toEqual(['bash', 'dash', 'zsh', 'fish', 'ash', '/bin/sh'])
    expect(merged.find(item => item.id === 'bash')).toEqual({ id: 'bash', path: 'bash', syntax: 'zsh' })
    expect(merged.find(item => item.id === '/bin/sh')).toEqual({ id: '/bin/sh', path: '/bin/sh', syntax: 'dash' })
    expect(BUILTIN_SHELL_EXECUTIONS).toHaveLength(5)
  })

  it('extracts the current token after shell whitespace', () => {
    expect(completionToken('')).toBe('')
    expect(completionToken('git ')).toBe('')
    expect(completionToken('git ch')).toBe('ch')
    expect(completionToken('git\tch')).toBe('ch')
  })

  it('parses unique bounded plain rows', () => {
    expect(parseCompletionLines('echo\necho\n\t\ncat\n', 2)).toEqual([{ name: 'echo' }, { name: 'cat' }])
  })

  it('parses fish descriptions, empty rows, and duplicate names', () => {
    expect(parseFishCompletionLines('\ncat\tfiles\ncat\tduplicate\necho\t\n', 3)).toEqual([
      { name: 'cat', description: 'files' },
      { name: 'echo' },
    ])
  })
})
