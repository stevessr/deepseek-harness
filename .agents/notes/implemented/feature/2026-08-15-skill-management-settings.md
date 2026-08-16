# Agent Note: Settings-backed per-skill management

Status: implemented

English | [中文](2026-08-15-skill-management-settings.zh.md)

## Problem

Local skills carry their model and user invocation policy in each SKILL.md frontmatter. Changing that policy means editing every skill file, and no surface answers which skills exist across the three location classes — installation-owned system roots, user roots, and each workspace's project roots — without collapsing them into one winning-name catalog. Users also need token-conscious choices beyond the file's own two booleans: some skills should stay model-loadable with a full catalog line, some should contribute only their name, and some should disappear from one or both invocation surfaces.

## Decision

`@deepseek-ai/dsh-skill-manager` is the settings-backed management service. It owns the `skills` settings namespace (`entries` keyed by SKILL.md path), watches it live, and publishes two Typert Remotes. The Host API proxy explicitly exposes the `skills` namespace to the loopback Web configuration plane when the manager is composed. `skillManager/inventory` groups installation skills (`$DSH_HOME/skills/.system`, `$DSH_BUNDLED_SKILL_DIR`, `customSkillDirs`), user skills (`$DSH_HOME/skills`, `~/.agents/skills`), and every registered workspace's `.dsh/skills` plus `.agents/skills` into independent lists — workspace entries stay inside their owning workspace group — and appends the `orphaned` keys it finds stored without a discovered skill. `skillManager/clearOrphanedEntries` removes exactly those orphaned keys through a settings `replace` guarded by the namespace revision, recomputing once when a concurrent write rejects with `SETTINGS_CONFLICT`, and reports the removed count.

Each path-keyed override selects one of five modes. `default` forces model and user invocation on and renders the normal name-plus-description catalog line; `name` does the same but renders the catalog line as the name only; `original` is the absence of an override and leaves frontmatter in control; `disabled` keeps user invocation while removing model catalog and loader access; `hidden` removes both. `ctx.skills.list()` and `ctx.skills.get()` resolve the optional `ctx.skillManager` policy for every winning candidate, and `dsh-tool-skill` reads the resolved presentation flag when rendering catalog entries, so existing consumers enforce the override without a second lookup.

The local filesystem provider now discovers `$DSH_HOME/skills/.system` as `source: system-dsh` at rank 450 (below project and custom roots, above user agents and bundled), while the user `.dsh/skills` root keeps skipping that child so system skills appear exactly once. The WebUI package `@deepseek-ai/dsh-client-ui-settings-skills` registers the Skills settings section, renders the grouped inventory, and writes mode changes through the client settings scope; selecting `original` deletes the key. The section re-reads the inventory every time it mounts and through a refresh button, and renders orphaned keys in their own group with a cleanup action wired to `clearOrphanedEntries`.

## Alternatives considered

**Write frontmatter edits from the browser.** Rejected: system and bundled roots may be read-only, concurrent editors would need their own conflict protocol, and frontmatter cannot express name-only catalog rendering.

**Store overrides inside the skill registry cache.** Rejected: settings is the durable, hot-reloadable owner already consumed by every other WebUI preference, and a cache keyed by path would outlive file moves without a visible settings document to clean.

**Add the inventory to `skill.list`.** Rejected: that RPC is session-addressed and returns only user-invocable winners; management needs all roots and all workspace groups regardless of any session.

**Keep `.system` hidden and manage only bundled skills as system.** Rejected: installation-managed skills already have a reserved home under `$DSH_HOME/skills/.system`; keeping it undiscoverable would make the system group a settings page fiction.

**Auto-prune orphaned overrides during each scan.** Rejected: a temporarily absent workspace (unmounted, renamed later in the same session) would look orphaned, so an automatic delete would silently discard overrides the user still wants. Orphans stay stored, are surfaced by the inventory, and are removed only by an explicit cleanup request.

## Consequences

The WebUI Settings panel gains a Skills section with independent system, user, and per-workspace groups. Mode changes are ordinary settings writes: they hot-publish to the manager, alter effective invocation and presentation on the next registry read, and make `dsh-tool-skill` republish its durable catalog. Skills without a stable SKILL.md path (runtime and remote providers) remain unmanaged and unlisted. Moving a skill file orphans its settings key; the inventory surfaces the orphan and the section cleans it up on request.
