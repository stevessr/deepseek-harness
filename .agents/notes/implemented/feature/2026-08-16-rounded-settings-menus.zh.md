# Agent Note：设置页圆角菜单

Status: implemented

[English](2026-08-16-rounded-settings-menus.md) | 中文

## 问题

原生 select 控件让插件、MCP 和 Skills 设置使用依赖浏览器的表面样式。已有的插件卡片菜单与 Skills 模式选择器也使用不同的实现，因此主题切换时无法让设置页保持统一的交互。

## 决策

所有插件设置选择都使用共享的 `Menu` 组件，配合胶囊形触发器、主题别名、选中项反馈、可用键盘访问的菜单语义和 portal 定位。已有插件选择字段使用公共的 `ChoiceMenu`；MCP 传输方式和 Skills 模式也使用相同的受控模式处理各自的页面状态。

## 考虑过的替代方案

**保留原生 select，只修改外观。** 否决，因为浏览器拥有的选项列表无法可靠跟随 WebUI 主题，也无法保证在带 overflow 的容器内不被裁剪。

**为每个设置页创建独立的下拉组件。** 否决，因为重复的触发器行为会让插件卡片、MCP 和 Skills 设置之间的可访问性、选中状态与关闭行为逐渐分叉。

## 影响

设置选择器现在在浅色和深色主题下都打开相同的圆角菜单表面，即使字段位于有裁剪的卡片或面板内也能正常显示。浏览器原生 option 角色被共享的 menuitem 角色替代，因此聚焦测试和未来使用方需要通过菜单交互选择值，而不是派发原生 change 事件。

## 测试

插件字段、插件分区、Skills 分区和 Skills 样式测试覆盖菜单选择、传输补丁、只读状态、模式提示和主题别名。最终验证仍包含包级 TypeScript 检查与 bundle。

## 相关内容

- [插件设置参考](../../../../packages/client/ui-settings-plugins/README.md) —— 插件卡片与 MCP 设置。
- [Skills 设置参考](../../../../packages/client/ui-settings-skills/README.md) —— 分组 skill 清单与模式策略。
