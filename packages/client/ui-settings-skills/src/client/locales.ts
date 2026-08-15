/** Locale bundles for the Skills settings section. */

/** Locale keys this section renders. */
export type SkillsSettingsLocaleKey =
  | 'nav' | 'title' | 'intro' | 'loading' | 'loadError' | 'retry' | 'refresh'
  | 'unavailable' | 'readOnly' | 'saving' | 'saveFailed'
  | 'systemGroup' | 'userGroup' | 'workspaceGroup' | 'empty' | 'emptyGroup'
  | 'orphanedGroup' | 'orphanedIntro' | 'cleanOrphans' | 'cleaning' | 'cleanFailed'
  | 'pathLabel' | 'modeLabel' | 'modelBadge' | 'userBadge'
  | 'modeDefault' | 'modeDefaultHint'
  | 'modeName' | 'modeNameHint'
  | 'modeOriginal' | 'modeOriginalHint'
  | 'modeDisabled' | 'modeDisabledHint'
  | 'modeHidden' | 'modeHiddenHint'

/** English copy. */
export const en: Record<SkillsSettingsLocaleKey, string> = {
  nav: 'Skills',
  title: 'Skills',
  intro: 'Choose how each skill is injected and who can see it. System, user, and each workspace stay in their own groups.',
  loading: 'Loading skills…',
  loadError: 'Could not load the skill inventory.',
  retry: 'Retry',
  refresh: 'Refresh',
  unavailable: 'Skill management is not available in this deployment.',
  readOnly: 'The settings document is read-only.',
  saving: 'Saving…',
  saveFailed: 'Could not save the skill setting.',
  systemGroup: 'System',
  userGroup: 'User',
  workspaceGroup: 'Workspace',
  empty: 'No skills found.',
  emptyGroup: 'No skills in this group.',
  orphanedGroup: 'Stale overrides',
  orphanedIntro: 'These settings reference skills that no longer exist (deleted, renamed, or moved workspace). They have no effect and can be cleaned up.',
  cleanOrphans: 'Clean up',
  cleaning: 'Cleaning up…',
  cleanFailed: 'Could not clean up stale overrides.',
  pathLabel: 'Location',
  modeLabel: 'Injection and visibility',
  modelBadge: 'Model',
  userBadge: 'User',
  modeDefault: 'Default injection',
  modeDefaultHint: 'Visible to model and user; the catalog shows name and description, and the model can load the full skill.',
  modeName: 'Name-only injection',
  modeNameHint: 'Visible to model and user; the catalog shows only the skill name.',
  modeOriginal: 'Original management',
  modeOriginalHint: 'Use the skill file\'s own disable-model-invocation and user-invocable frontmatter.',
  modeDisabled: 'Disable injection',
  modeDisabledHint: 'Hidden from the model; users can still invoke it by name.',
  modeHidden: 'Invisible',
  modeHiddenHint: 'Hidden from both the model and user surfaces.',
}

/** Chinese copy. */
export const zh: Record<SkillsSettingsLocaleKey, string> = {
  nav: 'Skills 管理',
  title: 'Skills 管理',
  intro: '为每个 skill 选择注入与可见方式。系统、用户和各个工作区独立分组显示。',
  loading: '正在加载 skills…',
  loadError: '无法加载 skill 清单。',
  retry: '重试',
  refresh: '刷新',
  unavailable: '当前部署未提供 skills 管理。',
  readOnly: '设置文档为只读。',
  saving: '正在保存…',
  saveFailed: '无法保存 skill 设置。',
  systemGroup: '系统',
  userGroup: '用户',
  workspaceGroup: '工作区',
  empty: '未发现任何 skills。',
  emptyGroup: '该分组没有 skills。',
  orphanedGroup: '失效的覆盖项',
  orphanedIntro: '以下设置项对应的 skill 已不存在(已删除、重命名或工作区变更),不再生效,可一键清理。',
  cleanOrphans: '清理失效项',
  cleaning: '正在清理…',
  cleanFailed: '清理失败,请重试。',
  pathLabel: '位置',
  modeLabel: '注入与可见性',
  modelBadge: '模型',
  userBadge: '用户',
  modeDefault: '默认注入',
  modeDefaultHint: '模型与用户均可见；目录显示名称和描述，模型可按需加载完整内容。',
  modeName: '仅注入名称',
  modeNameHint: '模型与用户均可见；模型目录仅显示 skill 名称。',
  modeOriginal: '原版管理方式',
  modeOriginalHint: '沿用 skill 文件自身的 disable-model-invocation 与 user-invocable frontmatter。',
  modeDisabled: '禁用注入',
  modeDisabledHint: '对模型隐藏；用户仍可按名称调用。',
  modeHidden: '不可见',
  modeHiddenHint: '对模型与用户界面均隐藏。',
}
