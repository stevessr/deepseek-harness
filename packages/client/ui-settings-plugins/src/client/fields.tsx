/**
 * Hand-written controls for the plugin configuration forms. Each renders one
 * field's label, its staged text, whether saving would leave an override, and
 * — when one stands — the reset that stages a clear back to the composition
 * layer. Nothing here writes: a control reports what the user typed, and the
 * card's save is the single point where a draft becomes a document mutation.
 */

import type { ReactNode } from 'react'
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
  /** Placeholder shown while the draft is empty. */
  placeholder?: string
}) {
  const { numeric, placeholder, onEdit, ...frame } = props
  return (
    <FieldFrame {...frame}>
      <input
        id={frame.id}
        className={frame.invalid ? css.inputInvalid : css.input}
        type="text"
        {...numeric === true ? { inputMode: 'numeric' as const } : {}}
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
