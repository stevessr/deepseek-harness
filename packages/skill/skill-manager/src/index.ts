/**
 * Settings-backed skill management service.
 *
 * The service owns the `skills` settings namespace, resolves the per-skill
 * injection/visibility override consumed by `ctx.skills` and `dsh-tool-skill`,
 * and publishes a grouped system/user/workspace inventory for the WebUI
 * settings page through one direct Typert Remote.
 *
 * @module @deepseek-ai/dsh-skill-manager
 */

import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { discoverSkillRoot, type SkillRoot } from '@deepseek-ai/dsh-skill-filesystem'
import type { SkillCandidate, SkillPolicy, SkillPolicyResolver } from '@deepseek-ai/dsh-skill'
import { settingsNamespace, SettingsConflictError } from '@deepseek-ai/dsh-settings'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import type {
  SkillManagerClearResult,
  SkillManagerEntry,
  SkillManagerInventory,
  SkillManagerMode,
  SkillManagerWorkspaceGroup,
} from './types.ts'

export type * from './types.ts'

/** Settings namespace persisted under `settings.yaml`. */
export const SKILL_MANAGER_SETTINGS_NS = settingsNamespace('skills')

const SKILL_MANAGER_MODES = ['default', 'name', 'original', 'disabled', 'hidden'] as const
/** Conflicting cleanup retries before a request fails to the caller. */
const MAX_CLEAR_ATTEMPTS = 2

/** Settings section accepted by the manager. */
export const SkillManagerSettingsSchema = z.object({
  entries: z.dict(z.union(SKILL_MANAGER_MODES)).default({}),
})

/** Deployment-varying skill roots used for inventory discovery. */
export interface Config {
  /** Harness home; defaults to `$DSH_HOME` or `~/.dsh`. */
  dshHome?: string
  /** Shared agent config root; defaults to `$DSH_AGENTS_HOME` or `~/.agents`. */
  agentsHome?: string
  /** Bundled skill root; defaults to `$DSH_BUNDLED_SKILL_DIR` when default roots are included. */
  bundledSkillDir?: string
  /** Additional skill roots grouped under the system location. */
  customSkillDirs?: string[]
}

interface ResolvedConfig {
  dshHome: string
  agentsHome: string
  bundledSkillDir: string | undefined
  customSkillDirs: string[]
}

/** A workspace-shaped source used when no Workspace registry is mounted. */
interface WorkspaceLike {
  readonly id: string
  readonly path: string
  readonly title: string
}

interface WorkspaceRegistryLike {
  list(): readonly WorkspaceLike[]
}

/** Resolve and validate the deployment-varying inventory roots. */
function resolveConfig(config: Config): ResolvedConfig {
  return {
    dshHome: resolveDshHome(config.dshHome),
    agentsHome: resolve(config.agentsHome ?? process.env.DSH_AGENTS_HOME ?? join(homedir(), '.agents')),
    bundledSkillDir: config.bundledSkillDir ?? process.env.DSH_BUNDLED_SKILL_DIR,
    customSkillDirs: (config.customSkillDirs ?? []).map(path => resolve(path)),
  }
}

/** Stable settings key for one discovered filesystem skill. */
function skillEntryId(candidate: SkillCandidate): string {
  return candidate.path ?? `${candidate.source}:${candidate.name}`
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    skillManager: SkillManagerService
  }
}

/**
 * Settings-backed skill-management service.
 */
export class SkillManagerService extends TypertRemoteService implements SkillPolicyResolver {
  static inject = ['settings']

  static Config: z<Config> = z.object({
    dshHome: z.string(),
    agentsHome: z.string(),
    bundledSkillDir: z.string(),
    customSkillDirs: z.array(z.string()).default([]),
  })

  private readonly resolved: ResolvedConfig
  private modes = new Map<string, SkillManagerMode>()

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'skillManager')
    this.resolved = resolveConfig(config)
    const scope = this.ctx.settings.register(SKILL_MANAGER_SETTINGS_NS, SkillManagerSettingsSchema)
    this.applySettings(scope.get().entries)
    const stop = scope.watch((next) => { this.applySettings(next.entries) })
    this.ctx.effect(() => stop, 'skill-manager settings watch')
  }

  /**
   * Resolve the manager override for one winning skill candidate.
   * @param skill - candidate metadata; `path` selects the persisted override.
   * @returns the effective policy, or `undefined` for original management.
   */
  resolve(skill: Pick<SkillCandidate, 'name' | 'source' | 'provider' | 'path'>): SkillPolicy | undefined {
    if (skill.path === undefined) return undefined
    const mode = this.modes.get(skill.path) ?? 'original'
    if (mode === 'original') return undefined
    return {
      mode,
      invocation: mode === 'hidden'
        ? { modelInvocable: false, userInvocable: false }
        : mode === 'disabled'
          ? { modelInvocable: false, userInvocable: true }
          : { modelInvocable: true, userInvocable: true },
      catalogDescription: mode !== 'name',
    }
  }

  /**
   * Publish the grouped inventory for the WebUI settings page.
   * @returns system, user, and per-workspace skill rows with their current
   *   modes, plus persisted overrides that match no discovered skill.
   */
  @Remote('inventory')
  async inventory(): Promise<SkillManagerInventory> {
    const groups = await this.collectGroups()
    const discovered = this.discoveredIds(groups)
    const orphaned = [...this.modes.entries()]
      .filter(([id]) => !discovered.has(id))
      .map(([id, mode]) => ({ id, mode }))
      .sort((left, right) => left.id.localeCompare(right.id))
    return { ...groups, orphaned }
  }

  /**
   * Remove persisted overrides whose keys match no currently discovered skill.
   * The removal is a settings replace guarded by the namespace revision, so a
   * concurrent mode write rejects with {@link SettingsConflictError} and the
   * request recomputes once against the fresh entries.
   * @returns how many stale keys this request removed.
   */
  @Remote('clearOrphanedEntries')
  async clearOrphanedEntries(): Promise<SkillManagerClearResult> {
    const orphanedIds = await this.scanOrphanedIds()
    return this.removeOrphaned(orphanedIds, 0)
  }

  private async scanOrphanedIds(): Promise<ReadonlySet<string>> {
    const discovered = this.discoveredIds(await this.collectGroups())
    return new Set([...this.modes.keys()].filter(id => !discovered.has(id)))
  }

  private discoveredIds(groups: {
    readonly system: readonly SkillManagerEntry[]
    readonly user: readonly SkillManagerEntry[]
    readonly workspaces: readonly SkillManagerWorkspaceGroup[]
  }): Set<string> {
    const discovered = new Set<string>()
    for (const entry of [...groups.system, ...groups.user, ...groups.workspaces.flatMap(group => group.skills)]) {
      discovered.add(entry.id)
    }
    return discovered
  }

  private async removeOrphaned(ids: ReadonlySet<string>, attempt: number): Promise<SkillManagerClearResult> {
    const remaining: Record<string, SkillManagerMode> = {}
    for (const [id, mode] of this.modes) if (!ids.has(id)) remaining[id] = mode
    const cleared = this.modes.size - Object.keys(remaining).length
    if (cleared === 0) return { cleared: 0 }
    const revision = this.ctx.settings.describe()
      .find(descriptor => descriptor.ns === SKILL_MANAGER_SETTINGS_NS)?.revision
    try {
      await this.ctx.settings.replace(SKILL_MANAGER_SETTINGS_NS, { entries: remaining }, revision)
      return { cleared }
    } catch (error) {
      if (!(error instanceof SettingsConflictError) || attempt >= MAX_CLEAR_ATTEMPTS - 1) throw error
      return this.removeOrphaned(ids, attempt + 1)
    }
  }

  private async collectGroups(): Promise<{
    system: SkillManagerEntry[]
    user: SkillManagerEntry[]
    workspaces: SkillManagerWorkspaceGroup[]
  }> {
    const workspaceRegistry = this.ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
    const workspaces: readonly WorkspaceLike[] = workspaceRegistry?.list() ?? [{
      id: 'workspace',
      path: process.cwd(),
      title: basename(process.cwd()),
    }]
    const [system, user, workspaceGroups] = await Promise.all([
      this.scanSystem(),
      this.scanUser(),
      Promise.all(workspaces.map(workspace => this.scanWorkspace(workspace))),
    ])
    return { system, user, workspaces: workspaceGroups }
  }

  private applySettings(entries: Record<string, SkillManagerMode> | undefined): void {
    this.modes = new Map(Object.entries(entries ?? {}))
  }

  private async scanSystem(): Promise<SkillManagerEntry[]> {
    const roots: SkillRoot[] = [
      { path: join(this.resolved.dshHome, 'skills', '.system'), source: 'system-dsh', rank: 0 },
    ]
    if (this.resolved.bundledSkillDir !== undefined) {
      roots.push({ path: resolve(this.resolved.bundledSkillDir), source: 'bundled', rank: 0, trustedHost: true })
    }
    roots.push(...this.resolved.customSkillDirs.map(path => ({ path, source: 'custom', rank: 0 })))
    return this.scan(roots, 'system')
  }

  private async scanUser(): Promise<SkillManagerEntry[]> {
    const roots: SkillRoot[] = [
      { path: join(this.resolved.dshHome, 'skills'), source: 'user-dsh', rank: 0, skipSystem: true },
      { path: join(this.resolved.agentsHome, 'skills'), source: 'user-agents', rank: 0 },
    ]
    return this.scan(roots, 'user')
  }

  private async scanWorkspace(workspace: WorkspaceLike): Promise<SkillManagerWorkspaceGroup> {
    const roots: SkillRoot[] = [
      { path: join(workspace.path, '.dsh', 'skills'), source: 'project-dsh', rank: 0, projectRoot: workspace.path },
      { path: join(workspace.path, '.agents', 'skills'), source: 'project-agents', rank: 0, projectRoot: workspace.path },
    ]
    const skills = await this.scan(roots, 'workspace', workspace)
    return {
      workspaceId: workspace.id,
      path: workspace.path,
      title: workspace.title,
      skills,
    }
  }

  private async scan(
    roots: readonly SkillRoot[],
    location: SkillManagerEntry['location'],
    workspace?: WorkspaceLike,
  ): Promise<SkillManagerEntry[]> {
    const entries: SkillManagerEntry[] = []
    for (const root of roots) {
      const candidates = await discoverSkillRoot(root, this.ctx, 'skill-manager')
      for (const candidate of candidates) entries.push(this.entry(candidate, location, workspace))
    }
    return entries.sort((left, right) => left.name.localeCompare(right.name))
  }

  private entry(candidate: SkillCandidate, location: SkillManagerEntry['location'], workspace?: WorkspaceLike): SkillManagerEntry {
    const id = skillEntryId(candidate)
    return {
      id,
      name: candidate.name,
      description: candidate.description,
      ...candidate.whenToUse === undefined ? {} : { whenToUse: candidate.whenToUse },
      path: candidate.path ?? '',
      source: candidate.source,
      location,
      ...workspace === undefined ? {} : {
        workspaceId: workspace.id,
        workspacePath: workspace.path,
        workspaceTitle: workspace.title,
      },
      invocation: { ...candidate.invocation },
      mode: this.modes.get(id) ?? 'original',
    }
  }
}

export default SkillManagerService
