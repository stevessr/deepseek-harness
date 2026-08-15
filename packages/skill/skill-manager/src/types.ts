/**
 * Pure types of the skill-management domain: the wire vocabulary shared by the
 * Host inventory Remote and the browser settings page. Types only — every
 * runtime value (settings schema, service) lives in `index.ts`.
 *
 * @module @deepseek-ai/dsh-skill-manager/types
 */

/** Per-skill injection/visibility choice persisted under the `skills` settings namespace. */
export type SkillManagerMode =
  | 'default'
  | 'name'
  | 'original'
  | 'disabled'
  | 'hidden'

/** Skill-location bucket shown as an independent group in the settings page. */
export type SkillManagerLocation = 'system' | 'user' | 'workspace'

/** Original frontmatter invocation policy, before manager overrides. */
export interface SkillManagerInvocation {
  /** Whether the skill's own policy permits model catalogs and loading. */
  readonly modelInvocable: boolean
  /** Whether the skill's own policy permits user command catalogs and loading. */
  readonly userInvocable: boolean
}

/** One discovered skill row in the management inventory. */
export interface SkillManagerEntry {
  /** Stable override key; for filesystem skills this is the SKILL.md path. */
  readonly id: string
  /** Kebab-case skill name. */
  readonly name: string
  /** Short routing description parsed from frontmatter. */
  readonly description: string
  /** Optional extra routing guidance parsed from frontmatter. */
  readonly whenToUse?: string
  /** Absolute path of the skill's SKILL.md. */
  readonly path: string
  /** Source label produced by the local filesystem provider. */
  readonly source: string
  /** Location bucket this entry belongs to. */
  readonly location: SkillManagerLocation
  /** Workspace identity for `location: 'workspace'` entries. */
  readonly workspaceId?: string
  /** Workspace path for `location: 'workspace'` entries. */
  readonly workspacePath?: string
  /** Workspace title for `location: 'workspace'` entries. */
  readonly workspaceTitle?: string
  /** Original frontmatter invocation policy. */
  readonly invocation: SkillManagerInvocation
  /** Current persisted mode; `original` when no override is stored. */
  readonly mode: SkillManagerMode
}

/** One workspace and the skills discovered under its project roots. */
export interface SkillManagerWorkspaceGroup {
  /** Stable workspace record id, or a process-local fallback id. */
  readonly workspaceId: string
  /** Canonical workspace directory. */
  readonly path: string
  /** Workspace display title. */
  readonly title: string
  /** Skills discovered under this workspace, sorted by name. */
  readonly skills: readonly SkillManagerEntry[]
}

/** A persisted override key whose id no longer matches any discovered skill. */
export interface SkillManagerOrphanedEntry {
  /** Stored override key; for filesystem skills this is the SKILL.md path. */
  readonly id: string
  /** The stored mode, now without effect. */
  readonly mode: SkillManagerMode
}

/** Result of one stale-override cleanup request. */
export interface SkillManagerClearResult {
  /** Number of stale override keys removed by this request. */
  readonly cleared: number
}

/** Complete grouped inventory rendered by the settings page. */
export interface SkillManagerInventory {
  /** Installation-owned skills (`$DSH_HOME/skills/.system`, bundled, custom dirs). */
  readonly system: readonly SkillManagerEntry[]
  /** User-home skills (`$DSH_HOME/skills` and `~/.agents/skills`). */
  readonly user: readonly SkillManagerEntry[]
  /** One group per registered workspace; workspace skills are never flattened. */
  readonly workspaces: readonly SkillManagerWorkspaceGroup[]
  /** Persisted overrides with no matching discovered skill, sorted by id. */
  readonly orphaned: readonly SkillManagerOrphanedEntry[]
}
