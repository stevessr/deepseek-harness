/** Renderer for the llm-retry fallback-policy settings card. */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { ArrayField, SelectField, ValueField } from './fields.tsx'
import { PluginCard } from './PluginCard.tsx'
import type { RetryCardFace } from './retry-card-controller.ts'
import type {} from './slot-contract.ts'

/** Props bound by the settings slot runtime. */
export type RetryCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<RetryCardFace>

/**
 * Render the retry fallback policy form.
 * @param props - locale copy, card state, and staged actions.
 * @returns the retry configuration card.
 */
export function RetryCard(props: RetryCardProps) {
  const { t } = props
  const state = props.useRetryCard(snapshot => snapshot)
  const disabled = !state.writable
  const always = state.mode.text === 'always'
  return (
    <PluginCard
      t={t}
      titleKey="retryTitle"
      descriptionKey="retryDescription"
      state={state}
      onSave={props.save}
      onDiscard={props.discard}
    >
      <SelectField
        id="plugin-config-retry-mode"
        label={t('retryMode')}
        hint={t('retryModeHint')}
        emptyLabel={t('retryModeUnset')}
        options={[
          { value: 'normal', label: t('retryModeNormal') },
          { value: 'always', label: t('retryModeAlways') },
        ]}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('retryModeInvalid')}
        disabled={disabled}
        {...state.mode}
        onEdit={(text) => { props.edit('mode', text) }}
        onReset={() => { props.resetField('mode') }}
      />
      {always ? null : (
        <>
          <ValueField
            id="plugin-config-retry-max-retries"
            label={t('retryMaxRetries')}
            hint={t('retryMaxRetriesHint')}
            overriddenLabel={t('overridden')}
            resetLabel={t('reset')}
            invalidLabel={t('invalidNumber')}
            numeric
            number={{ min: 0, max: Number.MAX_SAFE_INTEGER, step: 1 }}
            disabled={disabled}
            {...state.maxRetries}
            onEdit={(text) => { props.edit('maxRetries', text) }}
            onReset={() => { props.resetField('maxRetries') }}
          />
          <ArrayField
            id="plugin-config-retryable-codes"
            label={t('retryableCodes')}
            hint={t('retryableCodesHint')}
            overriddenLabel={t('overridden')}
            resetLabel={t('reset')}
            invalidLabel={t('retryableCodesInvalid')}
            placeholder={t('arrayValuePlaceholder')}
            removeLabel={value => `${t('removeArrayValue')} ${value}`}
            disabled={disabled}
            {...state.retryableCodes}
            onEdit={(text) => { props.edit('retryableCodes', text) }}
            onReset={() => { props.resetField('retryableCodes') }}
          />
        </>
      )}
      <ValueField
        id="plugin-config-retry-initial-delay"
        label={t('retryInitialDelay')}
        hint={t('retryInitialDelayHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        number={{ min: 1, max: 2_147_483_647, step: 1 }}
        disabled={disabled}
        {...state.initialDelayMs}
        onEdit={(text) => { props.edit('initialDelayMs', text) }}
        onReset={() => { props.resetField('initialDelayMs') }}
      />
      <ValueField
        id="plugin-config-retry-max-delay"
        label={t('retryMaxDelay')}
        hint={t('retryMaxDelayHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        number={{ min: 1, max: 2_147_483_647, step: 1 }}
        disabled={disabled}
        {...state.maxDelayMs}
        onEdit={(text) => { props.edit('maxDelayMs', text) }}
        onReset={() => { props.resetField('maxDelayMs') }}
      />
      <ValueField
        id="plugin-config-retry-jitter"
        label={t('retryJitter')}
        hint={t('retryJitterHint')}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalidNumber')}
        numeric
        number={{ min: 0, max: 1, step: 0.01 }}
        disabled={disabled}
        {...state.jitterRatio}
        onEdit={(text) => { props.edit('jitterRatio', text) }}
        onReset={() => { props.resetField('jitterRatio') }}
      />
    </PluginCard>
  )
}
