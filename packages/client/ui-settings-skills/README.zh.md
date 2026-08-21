# @deepseek-ai/dsh-client-ui-settings-skills

[English](README.md) | 中文

WebUI 的 Skills 设置页。该浏览器插件注册一个 `settings.section` 条目，并以三个独立分组渲染 Host skill-manager 清单——系统、用户，以及每个已注册工作区各自一组——每一行显示 skill 名称、描述、路径、原始 frontmatter 调用标记和五档模式选择器。失效覆盖项（没有匹配到任何被发现 skill 的键）在独立分组中渲染并提供清理操作；刷新按钮按需重新读取清单。

五档模式选择器使用共享的圆角菜单组件而不是原生 select，因此触发器会跟随当前页面主题，菜单也不会被设置面板裁剪。

模式写入通过客户端 settings scope 进入由 `@deepseek-ai/dsh-skill-manager` 拥有的 `skills` 命名空间。选择“原版管理方式”会清除覆盖键；其余四种模式写入 `entries[path] = mode`，并通过 Host settings watch 与 skill 注册表策略解析实时生效。

## 模型体验

### Skills 设置

#### 模型看到的内容

本设置页只写 settings 值；模型可见的效果属于 Host `@deepseek-ai/dsh-skill-manager` 插件。目录、token 与 KV-cache 影响请参见该包的 Model Experience 章节。

#### Token 影响

本包不添加模型可见文本或工具 schema；token 影响由 Host skill-manager 与 dsh-tool-skill 负责。

#### KV Cache 影响

本包不组装请求。模式变更可能通过 Host skill-manager 改变持久 skill 目录，后者负责由此产生的缓存前缀变化。

## Known Limitations and Deferred Work

- **不支持新增/编辑/删除** —— 本页面只管理注入与可见性；创建或编辑 skill 仍是文件系统操作。
- **无实时清单推送** —— 页面在每次进入设置页以及点击刷新按钮时重新读取分组清单；页面保持打开期间文件系统变更不会被推送。
