/**
 * Hand-written controls for the plugin configuration forms. Each renders one
 * field's label, its staged text, whether saving would leave an override, and
 * — when one stands — the reset that stages a clear back to the composition
 * layer. Nothing here writes: a control reports what the user typed, and the
 * card's save is the single point where a draft becomes a document mutation.
 */

import { useState, type ReactNode } from 'react'
import { IconChevronDownOutline14, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ShellPathSetting, ShellSyntax } from './card-form.ts'
import css from './fields.module.css'

/** What every field control needs regardless of its value type. */
export interface FieldProps {
  /** Stable id associating the label with its control. */
  id: string
  /** Visible label. */
  label: string
  /** One-line explanation rendered under the control. */
  hint: string
  /** Draft text this control renders. */
  text: string
  /** True when saving would leave a user-layer entry for this field. */
  overridden: boolean
  /** True when the draft is not a value this field accepts. */
  invalid: boolean
  /** Copy for the overridden badge. */
  overriddenLabel: string
  /** Copy for the reset control. */
  resetLabel: string
  /** Copy shown in place of the hint while the draft is invalid. */
  invalidLabel: string
  /** Disables every control (read-only document, or an unavailable namespace). */
  disabled: boolean
  /** Stage draft text. */
  onEdit: (text: string) => void
  /** Stage a clear so the field re-inherits the composition layer. */
  onReset: () => void
}

/** One value a choice field can stage. */
export interface SelectOption {
  /** Stored value submitted when this option is selected. */
  value: string
  /** Localized label shown in the menu. */
  label: string
}

interface ChoiceMenuProps {
  id?: string
  ariaLabel: string
  value: string
  options: readonly SelectOption[]
  disabled: boolean
  invalid: boolean
  onSelect: (value: string) => void
}

/** Token-styled menu trigger shared by the terminal settings selectors. */
function ChoiceMenu(props: ChoiceMenuProps): ReactNode {
  const [open, setOpen] = useState(false)
  const selected = props.options.find(option => option.value === props.value)
  const label = selected?.label ?? props.value
  return (
    <Menu
      open={open}
      onClose={() => { setOpen(false) }}
      items={props.options.map(option => ({ id: option.value, label: option.label }))}
      selectedId={props.value}
      onSelect={(value) => {
        setOpen(false)
        props.onSelect(value)
      }}
      align="start"
      portal
      className={css['selectMenu'] ?? ''}
      anchor={(
        <button
          id={props.id}
          type="button"
          className={props.invalid ? css['selectTriggerInvalid'] : css['selectTrigger']}
          aria-label={props.ariaLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={props.disabled}
          onClick={() => { setOpen(value => !value) }}
        >
          <span className={css['selectValue']}>{label}</span>
          <IconChevronDownOutline14 className={css['selectChevron']} />
        </button>
      )}
    />
  )
}

/** A number field's browser and validation hints. */
export interface NumberInputOptions {
  /** Inclusive lower bound advertised to the browser. */
  min?: number
  /** Inclusive upper bound advertised to the browser. */
  max?: number
  /** Decimal increment accepted by the browser. */
  step?: number
}

type FramedFieldProps = Pick<FieldProps,
  'id' | 'label' | 'hint' | 'overridden' | 'invalid' | 'overriddenLabel'
  | 'resetLabel' | 'invalidLabel' | 'disabled' | 'onReset'
> & { children: ReactNode }

function FieldFrame(props: FramedFieldProps) {
  return (
    <div className={css.field}>
      <div className={css.head}>
        <label className={css.label} htmlFor={props.id}>{props.label}</label>
        {props.overridden
          ? (
            <span className={css.badges}>
              <span className={css.badge}>{props.overriddenLabel}</span>
              <button
                type="button"
                className={css.reset}
                disabled={props.disabled}
                onClick={props.onReset}
              >
                {props.resetLabel}
              </button>
            </span>
          )
          : null}
      </div>
      {props.children}
      <p className={props.invalid ? css.invalid : css.hint}>
        {props.invalid ? props.invalidLabel : props.hint}
      </p>
    </div>
  )
}

/**
 * A staged value field. `numeric` only hints the keypad: which drafts a field
 * accepts is decided by its spec, so the control never silently rewrites what
 * the user typed.
 * @param props - the field's copy, its staged text, and the edit actions.
 * @returns the labelled control.
 */
export function ValueField(props: FieldProps & {
  /** Hints a numeric keypad without narrowing what the control accepts. */
  numeric?: boolean
  /** Render a native number control with optional range hints. */
  number?: NumberInputOptions
  /** Placeholder shown while the draft is empty. */
  placeholder?: string
}) {
  const { numeric, number, placeholder, onEdit, ...frame } = props
  return (
    <FieldFrame {...frame}>
      <input
        id={frame.id}
        className={frame.invalid ? css.inputInvalid : css.input}
        type={number === undefined ? 'text' : 'number'}
        {...numeric === true ? { inputMode: 'numeric' as const } : {}}
        {...number?.min === undefined ? {} : { min: number.min }}
        {...number?.max === undefined ? {} : { max: number.max }}
        {...number?.step === undefined ? {} : { step: number.step }}
        {...frame.invalid ? { 'aria-invalid': true } : {}}
        value={frame.text}
        placeholder={placeholder ?? ''}
        disabled={frame.disabled}
        onChange={(event) => { onEdit(event.target.value) }}
      />
    </FieldFrame>
  )
}

/**
 * A checkbox-backed multi-select that stages a comma-separated draft.
 *
 * The card form deliberately keeps drafts as text so every field can share
 * the same staged-write protocol. This control owns only the presentation
 * and turns the selected values back into that text representation; the
 * controller remains responsible for parsing and validating the stored array.
 * @param props - field chrome, selectable values, and staged edit callbacks.
 * @returns the multi-select field.
 */
export function MultiSelectField(props: FieldProps & {
  /** Values the field accepts. */
  options: readonly SelectOption[]
}) {
  const { options, onEdit, ...frame } = props
  const selected = new Set(frame.text.split(',').map(value => value.trim()).filter(Boolean))
  const toggle = (value: string, checked: boolean): void => {
    const next = new Set(selected)
    if (checked) next.add(value)
    else next.delete(value)
    onEdit(options.filter(option => next.has(option.value)).map(option => option.value).join(', '))
  }
  return (
    <FieldFrame {...frame}>
      <div id={frame.id} className={css.multiSelect} role="group" aria-label={frame.label}>
        {options.map(option => (
          <label className={css.multiOption} key={option.value}>
            <input
              type="checkbox"
              value={option.value}
              checked={selected.has(option.value)}
              disabled={frame.disabled}
              onChange={(event) => { toggle(option.value, event.target.checked) }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </FieldFrame>
  )
}

/**
 * An editable array field rendered as removable value chips plus one text
 * input. The staged wire format is still comma-separated text, which lets an
 * existing card controller keep its array parser and validation rules.
 * @param props - field chrome and staged edit callbacks.
 * @returns the editable array field.
 */
export function ArrayField(props: FieldProps & {
  /** Placeholder for the next value. */
  placeholder?: string
  /** Accessible remove label for one value chip. */
  removeLabel?: (value: string) => string
}) {
  const { onEdit, placeholder = '', removeLabel = value => `Remove ${value}`, ...frame } = props
  const values = frame.text.split(',').map(value => value.trim()).filter(Boolean)
  const update = (next: readonly string[]): void => { onEdit(next.join(', ')) }
  return (
    <FieldFrame {...frame}>
      <div className={css.arrayField}>
        <div className={css.arrayValues}>
          {values.map((value, index) => (
            <span className={css.arrayValue} key={`${value}-${index}`}>
              <span>{value}</span>
              <button
                type="button"
                className={css.arrayRemove}
                aria-label={removeLabel(value)}
                disabled={frame.disabled}
                onClick={() => { update(values.filter((_, at) => at !== index)) }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <input
          id={frame.id}
          className={frame.invalid ? css.inputInvalid : css.input}
          type="text"
          placeholder={placeholder}
          disabled={frame.disabled}
          {...frame.invalid ? { 'aria-invalid': true } : {}}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ',') return
            event.preventDefault()
            const input = event.currentTarget
            const value = input.value.trim()
            if (value === '') return
            if (!values.includes(value)) update([...values, value])
            input.value = ''
          }}
          onChange={(event) => {
            if (!event.target.value.includes(',')) return
            const additions = event.target.value.split(',').map(value => value.trim()).filter(Boolean)
            const next = [...values]
            for (const value of additions) if (!next.includes(value)) next.push(value)
            update(next)
            event.target.value = ''
          }}
        />
      </div>
    </FieldFrame>
  )
}

function shellPathDraft(text: string): ShellPathSetting[] {
  try {
    const parsed: unknown = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is ShellPathSetting => {
      if (typeof value !== 'object' || value === null) return false
      const row = value as Record<string, unknown>
      return typeof row.path === 'string'
        && row.path.trim() !== ''
        && typeof row.syntax === 'string'
        && ['bash', 'dash', 'zsh', 'fish', 'ash', 'posix'].includes(row.syntax)
    })
  } catch {
    return []
  }
}

/**
 * An editable custom-shell field with one grammar selector per executable.
 * @param props - field chrome, grammar choices, and staged edit callbacks.
 * @returns the labelled custom-shell control.
 */
export function ShellPathsField(props: FieldProps & {
  /** Grammar choices shown for every custom executable. */
  options: readonly { value: ShellSyntax; label: string }[]
  /** Placeholder for a new executable path. */
  placeholder?: string
  /** Accessible remove label for one executable path. */
  removeLabel?: (value: string) => string
}) {
  const { options, placeholder = '', removeLabel = value => `Remove ${value}`, onEdit, ...frame } = props
  const entries = shellPathDraft(frame.text)
  const update = (next: readonly ShellPathSetting[]): void => { onEdit(JSON.stringify(next)) }
  return (
    <FieldFrame {...frame}>
      <div className={css.arrayField}>
        <div className={css.shellPathValues}>
          {entries.map((entry, index) => (
            <div className={css.shellPathRow} key={`${entry.path}-${index}`}>
              <input
                className={css.input}
                type="text"
                value={entry.path}
                disabled={frame.disabled}
                aria-label={entry.path}
                onChange={(event) => {
                  const next = entries.slice()
                  next[index] = { ...entry, path: event.target.value }
                  update(next)
                }}
              />
              <ChoiceMenu
                ariaLabel={`${entry.path} syntax`}
                value={entry.syntax}
                options={options}
                disabled={frame.disabled}
                invalid={frame.invalid}
                onSelect={(syntax) => {
                  const next = entries.slice()
                  next[index] = { ...entry, syntax: syntax as ShellSyntax }
                  update(next)
                }}
              />
              <button
                type="button"
                className={css.arrayRemove}
                aria-label={removeLabel(entry.path)}
                disabled={frame.disabled}
                onClick={() => { update(entries.filter((_, at) => at !== index)) }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <input
          id={frame.id}
          className={frame.invalid ? css.inputInvalid : css.input}
          type="text"
          placeholder={placeholder}
          disabled={frame.disabled}
          {...frame.invalid ? { 'aria-invalid': true } : {}}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            const path = event.currentTarget.value.trim()
            if (path === '' || entries.some(entry => entry.path === path)) return
            update([...entries, { path, syntax: 'posix' }])
            event.currentTarget.value = ''
          }}
        />
      </div>
    </FieldFrame>
  )
}

/**
 * A staged choice field. The empty option is useful for optional settings:
 * selecting it keeps the existing clear-to-inherit behavior of a text field.
 * @param props - the field's options, copy, staged value, and edit actions.
 * @returns the labelled choice control.
 */
export function SelectField(props: FieldProps & {
  /** Values the field accepts. */
  options: readonly SelectOption[]
  /** Label for the empty value; omit it when an empty draft is not allowed. */
  emptyLabel?: string
}) {
  const { options, emptyLabel, onEdit, ...frame } = props
  return (
    <FieldFrame {...frame}>
      <select
        id={frame.id}
        className={frame.invalid ? css.selectInvalid : css.select}
        {...frame.invalid ? { 'aria-invalid': true } : {}}
        value={frame.text}
        disabled={frame.disabled}
        onChange={(event) => { onEdit(event.target.value) }}
      >
        {emptyLabel === undefined ? null : <option value="">{emptyLabel}</option>}
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </FieldFrame>
  )
}

/** A token-styled menu field for settings whose choices should match page selectors. */
export function MenuSelectField(props: FieldProps & {
  /** Values the field accepts. */
  options: readonly SelectOption[]
  /** Label for the empty value; omit it when an empty draft is not allowed. */
  emptyLabel?: string
}) {
  const { options, emptyLabel, onEdit, ...frame } = props
  const menuOptions = emptyLabel === undefined
    ? options
    : [{ value: '', label: emptyLabel }, ...options]
  return (
    <FieldFrame {...frame}>
      <ChoiceMenu
        id={frame.id}
        ariaLabel={frame.label}
        value={frame.text}
        options={menuOptions}
        disabled={frame.disabled}
        invalid={frame.invalid}
        onSelect={onEdit}
      />
    </FieldFrame>
  )
}

/**
 * A write-only credential control. The value never rides a response, so the
 * control reports only whether one is configured and starts blank; a blank
 * draft writes nothing, which keeps the stored key rather than clearing it.
 * @param props - the field's copy, its staged text, and the configured state.
 * @returns the labelled control.
 */
export function SecretField(props: Pick<FieldProps, 'id' | 'label' | 'hint' | 'text' | 'disabled' | 'onEdit'> & {
  /** Whether the Host reports a configured credential for this reference. */
  configured: boolean
  /** Copy describing the configured state. */
  stateLabel: string
}) {
  return (
    <div className={css.field}>
      <div className={css.head}>
        <label className={css.label} htmlFor={props.id}>{props.label}</label>
        <span className={css.badges}>
          <span className={props.configured ? css.badge : css.badgeMuted}>{props.stateLabel}</span>
        </span>
      </div>
      <input
        id={props.id}
        className={css.input}
        type="password"
        autoComplete="off"
        value={props.text}
        disabled={props.disabled}
        onChange={(event) => { props.onEdit(event.target.value) }}
      />
      <p className={css.hint}>{props.hint}</p>
    </div>
  )
}
