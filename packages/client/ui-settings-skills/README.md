# @deepseek-ai/dsh-client-ui-settings-skills

English | [中文](README.zh.md)

WebUI Skills settings section. The browser plugin registers one `settings.section` entry and renders the Host skill-manager inventory in three independent groups — system, user, and one group per registered workspace — each row showing the skill name, description, path, original frontmatter invocation badges, and a five-mode selector. Stale overrides (keys with no matching discovered skill) render in their own group with a cleanup action, and a refresh button re-reads the inventory on demand.

The five-mode selector uses the shared rounded menu primitive instead of a native select, so its trigger follows the active page theme and its menu is not clipped by settings panels.

Mode writes go through the client settings scope to the `skills` namespace owned by `@deepseek-ai/dsh-skill-manager`. Selecting `original` clears the override key; the other four modes write `entries[path] = mode` and take effect live through the Host settings watch and skill-registry policy resolution.

## Model Experience

### Skills settings

#### What the model sees

The section writes only settings values; model-visible effects belong to the Host `@deepseek-ai/dsh-skill-manager` plugin. See that package's Model Experience section for catalog, token, and KV-cache effects.

#### Token effect

This package adds no model-visible text or tool schema; token effects are owned by the Host skill-manager and dsh-tool-skill.

#### KV Cache effect

This package does not assemble requests. A mode change can alter the durable skill catalog through the Host skill-manager, which owns the resulting cache-prefix change.

## Known Limitations and Deferred Work

- **No add/edit/delete** — the section manages only injection and visibility; creating or editing skills remains a filesystem operation.
- **No live inventory push** — the page re-reads the grouped inventory on every section visit and through the refresh button; filesystem changes are not pushed while the page stays open.
