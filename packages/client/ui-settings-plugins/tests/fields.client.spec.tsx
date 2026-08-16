// @vitest-environment jsdom
/**
 * Field-control behavior: what a control renders for a staged draft, how an
 * overridden field offers its reset, and that a control never writes on its own.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArrayField, MenuSelectField, MultiSelectField, SecretField, SelectField, ValueField } from '../src/client/fields.tsx'

afterEach(cleanup)

const frame = {
  id: 'field',
  label: 'Command timeout',
  hint: 'How long one command may run.',
  overriddenLabel: 'Overridden',
  resetLabel: 'Reset to default',
  invalidLabel: 'Enter a number.',
  disabled: false,
  overridden: false,
  invalid: false,
}

describe('ValueField', () => {
  it('stages every keystroke without writing', () => {
    const onEdit = vi.fn()
    render(<ValueField {...frame} text="60000" onEdit={onEdit} onReset={vi.fn()} />)

    fireEvent.change(screen.getByLabelText('Command timeout'), { target: { value: '9000' } })

    expect(onEdit).toHaveBeenCalledWith('9000')
  })

  it('renders the staged text it is given rather than a draft of its own', () => {
    const { rerender } = render(<ValueField {...frame} text="60000" onEdit={vi.fn()} onReset={vi.fn()} />)
    expect(screen.getByLabelText('Command timeout')).toHaveProperty('value', '60000')

    rerender(<ValueField {...frame} text="9000" onEdit={vi.fn()} onReset={vi.fn()} />)

    expect(screen.getByLabelText('Command timeout')).toHaveProperty('value', '9000')
  })

  it('offers the reset only while an override would stand', () => {
    const onReset = vi.fn()
    const { rerender } = render(<ValueField {...frame} text="9000" onEdit={vi.fn()} onReset={onReset} />)
    expect(screen.queryByRole('button', { name: 'Reset to default' })).toBeNull()

    rerender(<ValueField {...frame} overridden text="9000" onEdit={vi.fn()} onReset={onReset} />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }))

    expect(screen.getByText('Overridden')).toBeTruthy()
    expect(onReset).toHaveBeenCalledOnce()
  })

  it('replaces the hint with the reason an invalid draft cannot be saved', () => {
    render(<ValueField {...frame} invalid text="soon" onEdit={vi.fn()} onReset={vi.fn()} />)

    expect(screen.getByText('Enter a number.')).toBeTruthy()
    expect(screen.queryByText('How long one command may run.')).toBeNull()
    expect(screen.getByLabelText('Command timeout').getAttribute('aria-invalid')).toBe('true')
  })

  it('hints a numeric keypad and renders a placeholder when asked', () => {
    render(
      <ValueField
        {...frame}
        numeric
        placeholder="https://api.deepseek.com"
        text=""
        onEdit={vi.fn()}
        onReset={vi.fn()}
      />,
    )
    const input = screen.getByLabelText('Command timeout')

    expect(input.getAttribute('inputmode')).toBe('numeric')
    expect(input).toHaveProperty('placeholder', 'https://api.deepseek.com')
  })

  it('advertises a bounded native number control', () => {
    render(
      <ValueField
        {...frame}
        number={{ min: 1, max: 10, step: 0.5 }}
        text="5"
        onEdit={vi.fn()}
        onReset={vi.fn()}
      />,
    )
    const input = screen.getByLabelText('Command timeout')
    expect(input).toHaveProperty('type', 'number')
    expect(input).toHaveProperty('min', '1')
    expect(input).toHaveProperty('max', '10')
    expect(input).toHaveProperty('step', '0.5')
  })

  it('disables the control and its reset while the document is read-only', () => {
    render(<ValueField {...frame} disabled overridden text="9000" onEdit={vi.fn()} onReset={vi.fn()} />)

    expect(screen.getByLabelText('Command timeout')).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Reset to default' })).toHaveProperty('disabled', true)
  })
})

describe('MultiSelectField', () => {
  const options = [
    { value: 'server', label: 'Server' },
    { value: 'timeout', label: 'Timeout' },
    { value: 'rate', label: 'Rate limit' },
  ] as const

  it('stages selected values in option order', () => {
    const onEdit = vi.fn()
    const { rerender } = render(<MultiSelectField {...frame} text="timeout" options={options} onEdit={onEdit} onReset={vi.fn()} />)

    expect(screen.getByRole('checkbox', { name: 'Timeout' })).toHaveProperty('checked', true)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Server' }))
    expect(onEdit).toHaveBeenCalledWith('server, timeout')
    rerender(<MultiSelectField {...frame} text="server, timeout" options={options} onEdit={onEdit} onReset={vi.fn()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Timeout' }))
    expect(onEdit).toHaveBeenLastCalledWith('server')
  })
})

describe('ArrayField', () => {
  it('adds values from comma and removes individual chips', () => {
    const onEdit = vi.fn()
    render(
      <ArrayField
        {...frame}
        id="codes"
        label="Failure codes"
        text="SERVER, TIMEOUT"
        placeholder="Add code"
        removeLabel={value => `Remove ${value}`}
        onEdit={onEdit}
        onReset={vi.fn()}
      />,
    )
    const input = screen.getByLabelText('Failure codes')
    fireEvent.change(input, { target: { value: 'RATE_LIMIT,' } })
    expect(onEdit).toHaveBeenCalledWith('SERVER, TIMEOUT, RATE_LIMIT')
    fireEvent.click(screen.getByRole('button', { name: 'Remove SERVER' }))
    expect(onEdit).toHaveBeenLastCalledWith('TIMEOUT')
  })
})

describe('SelectField', () => {
  const selectFrame = {
    ...frame,
    label: 'Policy mode',
    hint: 'Choose a policy mode.',
    invalidLabel: 'Choose a supported policy mode.',
    options: [
      { value: 'normal', label: 'Bounded (normal)' },
      { value: 'always', label: 'Until cancellation (always)' },
    ],
    emptyLabel: 'Use plugin default',
  } as const

  it('stages a selected option and preserves the empty clear option', () => {
    const onEdit = vi.fn()
    render(<SelectField {...selectFrame} text="normal" onEdit={onEdit} onReset={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: 'Policy mode' })
    expect(trigger.textContent).toContain('Bounded (normal)')
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Use plugin default' })).toBeTruthy()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Until cancellation (always)' }))
    expect(onEdit).toHaveBeenCalledWith('always')
  })

  it('renders override reset and invalid feedback like a value field', () => {
    const onReset = vi.fn()
    render(<SelectField {...selectFrame} overridden invalid text="normal" onEdit={vi.fn()} onReset={onReset} />)

    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }))

    expect(onReset).toHaveBeenCalledOnce()
    expect(screen.getByText('Choose a supported policy mode.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Policy mode' }).getAttribute('aria-invalid')).toBe('true')
  })

  it('disables the menu and its reset while the document is read-only', () => {
    render(<SelectField {...selectFrame} disabled overridden text="normal" onEdit={vi.fn()} onReset={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Policy mode' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Reset to default' })).toHaveProperty('disabled', true)
  })
})

describe('MenuSelectField', () => {
  const selectFrame = {
    ...frame,
    label: 'Default shell',
    hint: 'Commands use this execution object.',
    options: [
      { value: 'bash', label: 'bash' },
      { value: 'zsh', label: 'zsh' },
    ],
  } as const

  it('uses the page selector menu and stages the selected value', () => {
    const onEdit = vi.fn()
    render(<MenuSelectField {...selectFrame} text="bash" onEdit={onEdit} onReset={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: 'Default shell' })
    expect(trigger.textContent).toContain('bash')
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'zsh' }))

    expect(onEdit).toHaveBeenCalledWith('zsh')
  })

  it('keeps the selector disabled with the rest of a read-only field', () => {
    render(<MenuSelectField {...selectFrame} text="bash" disabled onEdit={vi.fn()} onReset={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Default shell' })).toHaveProperty('disabled', true)
  })
})

describe('SecretField', () => {
  const secret = {
    id: 'key',
    label: 'API key',
    hint: 'Stored outside the settings file.',
    disabled: false,
  }

  it('stages the draft and never renders it', () => {
    const onEdit = vi.fn()
    render(
      <SecretField
        {...secret}
        text=""
        configured={false}
        stateLabel="No key is configured."
        onEdit={onEdit}
      />,
    )
    const input = screen.getByLabelText('API key')

    fireEvent.change(input, { target: { value: 'ds-secret' } })

    expect(onEdit).toHaveBeenCalledWith('ds-secret')
    expect(input).toHaveProperty('type', 'password')
    expect(input.getAttribute('autocomplete')).toBe('new-password')
  })

  it('reports the configured state the Host holds', () => {
    const { rerender } = render(
      <SecretField
        {...secret}
        text=""
        configured={false}
        stateLabel="No key is configured."
        onEdit={vi.fn()}
      />,
    )
    expect(screen.getByText('No key is configured.')).toBeTruthy()

    rerender(
      <SecretField
        {...secret}
        text="ds-secret"
        configured
        stateLabel="A key is configured."
        onEdit={vi.fn()}
      />,
    )

    expect(screen.getByText('A key is configured.')).toBeTruthy()
    expect(screen.getByLabelText('API key')).toHaveProperty('value', 'ds-secret')
  })

  it('disables the control when it is told to', () => {
    render(
      <SecretField
        {...secret}
        disabled
        text=""
        configured
        stateLabel="A key is configured."
        onEdit={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('API key')).toHaveProperty('disabled', true)
  })
})
