# @deepseek-ai/dsh-skill-manager

[English](README.md) | 中文

基于 settings 的逐 skill 管理服务。该插件注册 `skills` settings 命名空间，为 skill 注册表解析五种逐 skill 模式，并发布供 WebUI Skills 设置页使用的分组清单 Remote。

持久化结构为 `entries: { "<SKILL.md 路径>": mode }`。无条目时默认 `original`；用户在浏览器中选择原版管理方式时会清除对应键，因此原版管理始终表示“没有覆盖项”，而不是存储 `original`。

| 模式 | 模型调用 | 用户调用 | 模型目录 |
|---|---|---|---|
| `default` | 可见 | 可见 | 名称 + 描述 |
| `name` | 可见 | 可见 | 仅名称 |
| `original` | 由 frontmatter 决定 | 由 frontmatter 决定 | 名称 + 描述 |
| `disabled` | 不可见 | 可见 | 不出现 |
| `hidden` | 不可见 | 不可见 | 不出现 |

清单 Remote（`skillManager/inventory`）把 `$DSH_HOME/skills/.system`、`$DSH_BUNDLED_SKILL_DIR` 和 `customSkillDirs` 归入系统组；把 `$DSH_HOME/skills` 与 `~/.agents/skills` 归入用户组；并把每个已注册工作区的 `.dsh/skills` 与 `.agents/skills` 归入该工作区自己的分组。本地文件系统提供方也会以 `source: system-dsh` 发现 `$DSH_HOME/skills/.system`，使系统 skills 参与常规 agent 发现。

清单还返回 `orphaned` 列表：已持久化但没有匹配到任何当前被发现 skill 的覆盖键（skill 被删除或重命名，或工作区不再挂载）。清理 Remote（`skillManager/clearOrphanedEntries`）通过带 revision 保护的 settings replace 只移除这些键——并发模式写入会以 `SETTINGS_CONFLICT` 拒绝，移除操作会重新计算一次——并返回移除数量。孤儿键在清理前一直保留，因此覆盖项能在工作区暂时缺席后随其恢复。

## 模型体验

### 受管理的 skill 策略

#### 模型看到的内容

`ctx.skills.list()` 与 `ctx.skills.get()` 应用生效后的调用覆盖项，因此 `dsh-tool-skill` 的持久目录、`skill` 工具和用户 `/name` 手势都会在不变更自身执行代码的情况下遵守所选模式。`name` 模式使目录条目渲染为 `- \`name\`` 且不带描述；`disabled` 与 `hidden` 会从模型目录和加载器中移除该 skill。已有会话会在下一个 step 重新发布替换目录。

#### Token 影响

管理器不添加独立的提示词文本。生效模式会改变由 `dsh-tool-skill` 所有的目录行和已加载 skill 结果，因此最终 token 用量由这些消费方决定。

#### KV Cache 影响

仅当生效条目变化时目录消息才变化。`default`/`name` 切换会改变持久目录摘要并重新发布一条 `<system-reminder>`；`disabled`/`hidden` 切换会改变目录成员，并可能追加清空目录的 tombstone。

## Known Limitations and Deferred Work

- **仅限本地文件系统 skills** —— runtime 与远程提供方 skills 没有稳定的文件路径，因此不能设置覆盖项，也不会出现在清单中。
- **工作区清单为只读** —— 工作区成员来自 Workspace 注册表；管理器不会创建工作区，也不会修改 SKILL.md frontmatter。
- **每个 SKILL.md 路径一个覆盖键** —— 移动或重命名 skill 或工作区后，其覆盖项会孤立。清单会展示孤儿项，`clearOrphanedEntries` 会按需移除它们；没有任何机制自动清理。
