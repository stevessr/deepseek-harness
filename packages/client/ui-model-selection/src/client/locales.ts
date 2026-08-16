/**
 * `model` namespace dictionaries.
 *
 * `trigger.selectAria` reads identically to `trigger.fallback` today and is
 * still a separate key: the visible fallback label and the accessible name of
 * an unset trigger are free to diverge per locale, and folding it into
 * `trigger.aria` would announce the degenerate "Select model, current Select
 * model".
 */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'command.description': '选择本会话使用的模型',
  'option.loadError': '目录加载失败：{message}',
  'trigger.fallback': '选择模型',
  'trigger.selectAria': '选择模型',
  'trigger.aria': '选择模型，当前 {model}',
  'trigger.ariaEffort': '选择模型，当前 {model}，推理等级 {effort}',
  'menu.aria': '提供方、模型、服务等级与推理等级',
  'menu.providers': '提供方',
  'menu.settings': '模型设置',
  'search.providers': '搜索提供方或模型…',
  'search.providersAria': '搜索提供方或模型',
  'search.models': '搜索模型…',
  'search.modelsAria': '搜索当前提供方的模型',
  'provider.models': '{count} 个模型',
  'provider.modelsFor': '{provider} 的模型',
  'action.back': '返回模型',
  'action.moreSettings': '更多设置',
  'settings.providerModel': '提供方与模型',
  'settings.provider': '提供方',
  'settings.effort': '推理强度',
  'settings.serviceTier': '服务等级',
  'settings.unavailable': '不可用',
  'tier.standard': '标准',
  'tier.fast': '快',
  'tier.ultrafast': '超快',
  'effort.providerDefault': 'Default',
  'effort.quick': '推理强度',
  'effort.quickAria': '快捷调整推理强度',
  'status.loading': '正在刷新模型列表…',
  'error.action': '模型操作失败：{message}',
  'action.reload': '重新加载',
  'warning.groupLoad': '{name} 加载失败：{message}',
  'empty.providers': '没有可用的提供方。',
  'empty.models': '没有匹配的模型。',
  'blocked.composer': '当前模型不可用，请先选择模型',
} satisfies Record<string, string>

/** The model namespace key union. */
export type ModelKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'command.description': 'Select the model for this conversation',
  'option.loadError': 'Catalog failed to load: {message}',
  'trigger.fallback': 'Select model',
  'trigger.selectAria': 'Select model',
  'trigger.aria': 'Select model, current {model}',
  'trigger.ariaEffort': 'Select model, current {model}, reasoning effort {effort}',
  'menu.aria': 'Providers, models, service tiers, and reasoning effort',
  'menu.providers': 'Providers',
  'menu.settings': 'Model settings',
  'search.providers': 'Search providers or models…',
  'search.providersAria': 'Search providers or models',
  'search.models': 'Search models…',
  'search.modelsAria': 'Search models for the current provider',
  'provider.models': '{count} models',
  'provider.modelsFor': '{provider} models',
  'action.back': 'Back to models',
  'action.moreSettings': 'More settings',
  'settings.providerModel': 'Provider and model',
  'settings.provider': 'Provider',
  'settings.effort': 'Reasoning effort',
  'settings.serviceTier': 'Service tier',
  'settings.unavailable': 'Unavailable',
  'tier.standard': 'Standard',
  'tier.fast': 'Fast',
  'tier.ultrafast': 'Ultrafast',
  'effort.providerDefault': 'Default',
  'effort.quick': 'Reasoning',
  'effort.quickAria': 'Quick reasoning effort',
  'status.loading': 'Refreshing model list…',
  'error.action': 'Model operation failed: {message}',
  'action.reload': 'Reload',
  'warning.groupLoad': '{name} failed to load: {message}',
  'empty.providers': 'No providers available.',
  'empty.models': 'No matching models.',
  'blocked.composer': 'This model is unavailable — select one to continue',
} satisfies Record<ModelKey, string>
