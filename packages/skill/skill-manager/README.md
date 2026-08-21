# @deepseek-ai/dsh-skill-manager

English | [中文](README.zh.md)

Settings-backed per-skill management service. The plugin registers the `skills` settings namespace, resolves one of five per-skill modes for the skill registry, and publishes a grouped inventory Remote consumed by the WebUI Skills settings page.

The persisted section is `entries: { "<SKILL.md path>": mode }`. `original` is the default when no entry exists; the browser clears the key when a user selects it, so original management stays the absence of an override rather than a stored mode.

| Mode | Model invocation | User invocation | Model catalog |
|---|---|---|---|
| `default` | included | included | name + description |
| `name` | included | included | name only |
| `original` | frontmatter decides | frontmatter decides | name + description |
| `disabled` | excluded | included | absent |
| `hidden` | excluded | excluded | absent |

The inventory Remote (`skillManager/inventory`) scans `$DSH_HOME/skills/.system`, `$DSH_BUNDLED_SKILL_DIR`, and `customSkillDirs` into the system group; `$DSH_HOME/skills` and `~/.agents/skills` into the user group; and each registered workspace's `.dsh/skills` and `.agents/skills` into its own workspace group. The local filesystem provider also discovers `$DSH_HOME/skills/.system` as `source: system-dsh` so system skills participate in normal agent discovery.

The inventory also returns an `orphaned` list: persisted override keys that match no currently discovered skill (a deleted or renamed skill, or a workspace that stopped mounting). The cleanup Remote (`skillManager/clearOrphanedEntries`) removes exactly those keys through a revision-guarded settings replace — a concurrent mode write rejects with `SETTINGS_CONFLICT` and the removal recomputes once — and reports the removed count. Orphaned keys stay stored until cleanup runs, so an override survives a temporarily absent workspace and reappears with it.

## Model Experience

### Managed skill policy

#### What the model sees

Effective invocation overrides are applied by `ctx.skills.list()` and `ctx.skills.get()`, so the durable `dsh-tool-skill` catalog, the `skill` tool, and the user `/name` gesture all observe the selected mode without changing their own enforcement code. `name` mode makes catalog entries render as `- \`name\`` with no description; `disabled` and `hidden` remove the skill from the model catalog and loader. Existing sessions republish a replacement catalog on their next step when the persisted mode changes.

#### Token effect

The manager adds no independent prompt text. Its effective mode changes the catalog lines and loaded skill results owned by `dsh-tool-skill`, so those consumers determine the resulting token use.

#### KV Cache effect

Catalog messages change only when effective entries change. `default`/`name` transitions change the durable catalog digest and therefore republish one `<system-reminder>`; `disabled`/`hidden` transitions change catalog membership and may append the emptied-catalog tombstone.

## Known Limitations and Deferred Work

- **Local filesystem skills only** — runtime and remote-provider skills have no stable file path, so they cannot receive an override and are not listed in the inventory.
- **Workspace inventory is read-only** — workspace membership comes from the Workspace registry; the manager never creates workspaces or edits SKILL.md frontmatter.
- **One override key per SKILL.md path** — moving or renaming a skill or workspace orphans its override. The inventory surfaces orphans and `clearOrphanedEntries` removes them on request; nothing prunes them automatically.
