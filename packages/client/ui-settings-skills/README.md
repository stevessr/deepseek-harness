# @deepseek-ai/dsh-client-ui-settings-skills

English | [中文](README.zh.md)

WebUI Skills settings section. The browser plugin registers one `settings.section` entry and renders the Host skill-manager inventory in three independent groups — system, user, and one group per registered workspace — each row showing the skill name, description, path, original frontmatter invocation badges, and a five-mode selector.

Mode writes go through the client settings scope to the `skills` namespace owned by `@deepseek-ai/dsh-skill-manager`. Selecting `original` clears the override key; the other four modes write `entries[path] = mode` and take effect live through the Host settings watch and skill-registry policy resolution.

## Model Experience

The section writes only settings values; model-visible effects belong to the Host skill-manager. See that package's Model Experience section for catalog, token, and KV-cache effects.

## Known Limitations and Deferred Work

- **No add/edit/delete** — the section manages only injection and visibility; creating or editing skills remains a filesystem operation.
- **Inventory snapshot reloads manually** — the page re-reads the grouped inventory when it mounts and when the user retries, not as a live subscription.
