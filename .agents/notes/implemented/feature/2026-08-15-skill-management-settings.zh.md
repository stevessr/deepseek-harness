# Agent Note：基于 settings 的逐 skill 管理

Status: implemented

[English](2026-08-15-skill-management-settings.md) | 中文

## Problem

本地 skill 的模型与用户调用策略写在各 SKILL.md 的 frontmatter 中。修改策略意味着逐个编辑 skill 文件，而且没有任何界面能回答三类位置——安装级系统根、用户根、每个工作区的项目根——各自有哪些 skill，而不是把所有 skill 折叠成一份按获胜名称去重后的目录。用户还需要文件自身两个布尔值之外、对 token 更敏感的选择：有些 skill 应以完整目录行保持可加载，有些只应贡献名称，有些应从某个或两个调用面消失。

## Decision

`@deepseek-ai/dsh-skill-manager` 是基于 settings 的管理服务。它拥有 `skills` settings 命名空间（`entries` 以 SKILL.md 路径为键）、实时 watch，并发布两个 Typert Remote。Host API proxy 在 manager 组合存在时，明确把 `skills` 命名空间暴露给回环 Web 配置面。`skillManager/inventory` 把安装级 skills（`$DSH_HOME/skills/.system`、`$DSH_BUNDLED_SKILL_DIR`、`customSkillDirs`）、用户 skills（`$DSH_HOME/skills`、`~/.agents/skills`）以及每个已注册工作区的 `.dsh/skills` 与 `.agents/skills` 归入相互独立的列表——工作区条目保留在各自所属工作区组内——并追加已存储但没有被发现 skill 的 `orphaned` 键。`skillManager/clearOrphanedEntries` 通过带命名空间 revision 保护的 settings `replace` 只移除这些孤儿键；并发写入以 `SETTINGS_CONFLICT` 拒绝时会重新计算一次，并返回移除数量。

每个路径键覆盖项选择五种模式之一。`default` 强制模型与用户调用可见，并渲染常规“名称 + 描述”目录行；`name` 同样强制两者可见，但目录行只渲染名称；`original` 表示没有覆盖项，由 frontmatter 控制；`disabled` 保留用户调用，同时移除模型目录与加载器访问；`hidden` 两者都移除。`ctx.skills.list()` 与 `ctx.skills.get()` 对每个获胜候选解析可选的 `ctx.skillManager` 策略，`dsh-tool-skill` 在渲染目录条目时读取解析后的呈现标记，因此现有消费者无需二次查询即可执行覆盖项。

本地文件系统提供方现在以 `source: system-dsh` 发现 `$DSH_HOME/skills/.system`（rank 450，低于项目与 custom 根，高于 user agents 与 bundled），而用户 `.dsh/skills` 根继续跳过该子目录，使系统 skills 恰好出现一次。WebUI 包 `@deepseek-ai/dsh-client-ui-settings-skills` 注册 Skills 设置页，渲染分组清单，并通过客户端 settings scope 写入模式变更；选择 `original` 会删除对应键。设置页在每次挂载以及点击刷新按钮时重新读取清单，并把孤儿键渲染为独立分组，其清理操作连接到 `clearOrphanedEntries`。

## Alternatives considered

**从浏览器直接修改 frontmatter。** 否决：系统与 bundled 根可能是只读的，并发编辑器需要自己的冲突协议，而且 frontmatter 无法表达“仅名称”目录渲染。

**把覆盖项存在 skill 注册表缓存里。** 否决：settings 是持久、可热加载的所有者，已被其他 WebUI 偏好使用；而以路径为键的缓存会在文件移动后继续存在，却没有可见的 settings 文档可供清理。

**把清单并入 `skill.list`。** 否决：该 RPC 按会话寻址，且只返回用户可调用的获胜项；管理需要所有根和所有工作区组，而不依赖任何会话。

**继续隐藏 `.system`，只把 bundled 当系统管理。** 否决：安装管理的 skills 在 `$DSH_HOME/skills/.system` 下已有保留位置；继续不发现它会让系统分组成为设置页的摆设。

**每次扫描时自动清理孤儿覆盖项。** 否决：暂时缺席的工作区（未挂载、稍后重命名）会看起来像孤儿，自动删除会静默丢弃用户仍需要的覆盖项。孤儿项保持存储，由清单展示，仅在显式清理请求时移除。

## Consequences

WebUI 设置面板新增 Skills 页，系统、用户和每个工作区独立分组。模式变更是普通 settings 写入：实时发布到管理器，在下一次注册表读取时改变生效调用与呈现策略，并让 `dsh-tool-skill` 重新发布持久目录。没有稳定 SKILL.md 路径的 skills（runtime 与远程提供方）仍不受管理、不列入清单。移动 skill 文件会让其 settings 键孤立；清单会展示该孤儿项，设置页按需清理。
