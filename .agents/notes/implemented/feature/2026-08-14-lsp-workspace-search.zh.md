# Agent Note: LSP 工作区符号搜索

Status: implemented

[English](2026-08-14-lsp-workspace-search.md) | 中文

## 问题

LSP 能力仅支持基于源代码位置的导航和 hover 请求。模型无法按名称搜索语言服务器已索引的工作区符号，因此跨文件发现依赖文本文件系统搜索，丢失语义符号身份。

## 决策

LSP 能力公开 `workspaceSymbol` 查询操作。明确声明 `supportsWorkspaceSymbol` 的提供方通过 `workspace/symbol` 接收请求；服务向所有支持的提供方 fan-out，并合并成功返回的符号结果。导航仍按扩展名选择提供方，并保留瞬态文档打开／关闭语义。

面向模型的工具渲染符号名称、数字 kind、可选容器和相对于提供方工作区的 `path:line:character` 位置。缺少工作区符号能力时返回 `LSP_UNAVAILABLE`；格式错误的协议结果使用 `LSP_MALFORMED_RESPONSE`。规范值保留全部符号，呈现上限仍由消费方单独控制。

## 考虑过的替代方案

**要求工作区搜索携带源文件和光标。** 拒绝此方案，因为 `workspace/symbol` 是工作区查询，不需要瞬态文档或语言标识。

**按文件扩展名选择一个提供方。** 拒绝此方案，因为工作区查询可以跨越多种语言，且没有源文件扩展名；所有支持的提供方都必须共同参与。

## 后果

语义工作区搜索通过现有 LSP 能力和工具可用，不公开通用 JSON-RPC。提供方必须明确选择支持，混合语言工作区可以返回多个服务器的结果，消费方仍负责呈现上限。

## 测试

LSP 服务、stdio 转换、工具和渲染聚焦测试覆盖该操作；增量 TypeScript 构建覆盖 `dsh-lsp`、`dsh-lsp-stdio` 和 `dsh-tool-lsp`。
