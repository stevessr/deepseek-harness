# Agent Note: 显式自动审批策略

Status: implemented

[English](2026-08-14-automatic-approval.md) | 中文

## 问题

审批 seam 只有交互式 `ask` 和确定性的 `never` 策略。因此权限预设只能请求提示或拒绝升权，无法在没有应答者时明确授予请求的操作，浏览器权限选择器也没有自动审批选项。

## 决策

`ApprovalPolicy` 新增显式的 `always` 值。`ApprovalService` 在 waterfall 分发之前把 `always` 解析为已有的一次性 `allowed-once` 结果，同时照常记录 `approval/asked` 与 `approval/decided` 审计对。运行时上下文贡献会说明自动授予，使模型可见的策略保持真实；该策略不会创建持久授权，也不会超出被请求操作的范围。

默认权限预设表在现有交互式和完整访问预设旁新增 `workspace-write-auto`（`workspace-write` + `always`）。现有权限设置行读取动态 preset 枚举，因此新选项通过 WebUI 现有的设置写入路径可用，不需要旁路写入或客户端自有设置状态。

## 考虑过的替代方案

**把缺少应答者视为批准。** 拒绝此方案，因为缺少交互提供方时必须保持以拒绝方式关闭，不能默默改变默认 `ask` 策略的含义。

**只在浏览器中添加自动开关。** 拒绝此方案，因为审批策略归属主机能力，必须一致适用于 WebUI、headless、ACP 和 SDK 组合。

## 后果

- `ask` 仍为默认值，没有应答者时继续以拒绝方式关闭。
- `never` 仍是确定性拒绝，监听器不能绕过它。
- `always` 是显式的部署／会话选择，只对当前审批请求授予一次。
- 现有会话保留已记录的策略；新会话可以通过现有带 revision 检查的设置 wire 选择自动预设。
- 不引入按工具允许列表、记忆规则或撤销存储。

## 验证

- `pnpm exec vitest run packages/interaction/user-approval/tests/approval.spec.ts --config vitest.config.ts`
- `pnpm exec vitest run packages/interaction/permission-presets/tests/permission-presets.spec.ts --config vitest.config.ts`
- `pnpm exec tsc -b packages/interaction/user-approval/tsconfig.json packages/interaction/permission-presets/tsconfig.json --pretty false`
