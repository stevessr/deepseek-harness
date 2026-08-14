# LSP 导航与工作区搜索

[English](lsp.md) | 中文

LSP seam 是一个[能力 seam](../../.agents/notes/implemented/architecture/2026-07-15-lsp-capability-seam.md)：它在单一 `ctx.lsp` 服务上公开语义代码导航，并拆分到多个包：Service Definition（[dsh-lsp](../../packages/lsp/lsp)，`ctx.lsp` + 提供方注册表）、通用 Service Provider（[dsh-lsp-stdio](../../packages/lsp/lsp-stdio)，经过配置的 stdio 语言服务器宿主）和 Consumer（[dsh-tool-lsp](../../packages/lsp/tool-lsp)，即 `lsp` 工具 schema）。LSP 是**一项可选能力**，不属于 agent loop（智能体循环）主干，因此其词汇定义在此而非 [core.md](core.md) 中。更换提供方不会改变模型请求导航的方式。

源文件：[`packages/lsp/lsp/src/types.ts`](../../packages/lsp/lsp/src/types.ts)

## 操作与坐标

seam 与模型公开 5 项语义查询；该联合是闭合的，因此新增一项查询会通过编译强制要求同步修改 seam、提供方和工具。位置与范围采用从零开始的 UTF-16 坐标，与协议一致；面向模型的工具采用从 1 开始的光标约定，并在输入和输出时进行转换。`workspaceSymbol` 按查询字符串搜索提供方索引的工作区，不需要文件或光标。

```ts type-equiv
/**
 * The semantic queries the seam and model expose. A closed union: adding an
 * operation is a compile-enforced change across the seam, providers, and tool.
 */
type LspOperation = 'goToDefinition' | 'findReferences' | 'goToImplementation' | 'hover' | 'workspaceSymbol'
```

```ts type-equiv
/** A zero-based UTF-16 cursor coordinate, matching the LSP wire convention. */
interface LspPosition {
  /** Zero-based line. */
  readonly line: number
  /** Zero-based UTF-16 code-unit offset within the line. */
  readonly character: number
}
```

```ts type-equiv
/** A zero-based UTF-16 half-open range `[start, end)`. */
interface LspRange {
  readonly start: LspPosition
  readonly end: LspPosition
}
```

## 请求

导航请求携带 `filePath` 和从零开始的光标；工作区符号请求携带非空 `query`，并刻意不包含文件或光标。每个请求都携带 `workspaceRoot`；`languageId` 只由提供方为导航瞬态文档派生。超时与结果上限由消费方决定，因此实现不需要为字段提供默认值。

```ts type-equiv
/**
 * A caller's normalized query. Navigation requests carry a source position;
 * workspace-symbol requests carry a search string and intentionally have no
 * file or cursor because the server searches its indexed workspace.
 */
type LspQueryRequest =
  | {
    readonly operation: 'goToDefinition' | 'findReferences' | 'goToImplementation' | 'hover'
    /** The source file to query (relative to `workspaceRoot` or absolute). */
    readonly filePath: string
    /** The zero-based UTF-16 cursor position to query at. */
    readonly position: LspPosition
    /** The workspace root the provider resolves against and indexes. */
    readonly workspaceRoot: string
  }
  | {
    readonly operation: 'workspaceSymbol'
    /** The non-empty workspace symbol query. */
    readonly query: string
    /** The workspace root the provider resolves against and indexes. */
    readonly workspaceRoot: string
  }
```

```ts type-equiv
/** A request as a provider receives it: navigation carries a language id; workspace search does not. */
type LspProviderQuery =
  | (Extract<LspQueryRequest, { readonly filePath: string }> & { readonly languageId: string })
  | Extract<LspQueryRequest, { readonly operation: 'workspaceSymbol' }>
```

## 结果

这是一个闭合的可辨识联合：导航操作规范化为 `locations`，工作区搜索规范化为 `symbols`，`hover` 规范化为内容或 `null`。消费方使用 `switch` 对 `kind` 做穷尽处理，因此新增分支会使编译失败，直到完成处理。带位置的变体携带 `resolvedWorkspaceUri`，即提供方的规范工作区 `file:` URI。调用方相对化位置 URI 时应使用这一坐标，而不是对可能经过符号链接的请求根目录应用宿主平台路径规则。

```ts type-equiv
/** One resolved location: a document URI and the range within it. */
interface LspLocation {
  /** The target document URI (`file:` or otherwise), verbatim from the server. */
  readonly uri: string
  /** The range within the target document. */
  readonly range: LspRange
}
```

```ts type-equiv
/** Normalized hover content, or `null` for no hover at the position. */
interface LspHover {
  /** The normalized hover text (markdown or plaintext, provider-joined). */
  readonly contents: string
  /** The range the hover applies to, when the server supplied one. */
  readonly range?: LspRange
}
```

```ts type-equiv
/** One workspace symbol returned by `workspace/symbol`. */
interface LspSymbol {
  /** The symbol's display name. */
  readonly name: string
  /** The numeric LSP SymbolKind value. */
  readonly kind: number
  /** The symbol's document location. */
  readonly location: LspLocation
  /** Optional containing symbol or namespace. */
  readonly containerName?: string
}
```

```ts type-equiv
/**
 * The closed result union. Navigation operations normalize to `locations`,
 * workspace search normalizes to `symbols`, and `hover` normalizes to content
 * or `null`.
 */
type LspQueryResult =
  | { readonly kind: 'locations'; readonly locations: readonly LspLocation[]; readonly resolvedWorkspaceUri: string }
  | { readonly kind: 'symbols'; readonly symbols: readonly LspSymbol[]; readonly resolvedWorkspaceUri: string }
  | { readonly kind: 'hover'; readonly hover: LspHover | null }
```


## 提供方与服务

每个提供方拥有稳定的品牌化 `id` 和互斥的、小写且以点开头的扩展名映射。声明 `supportsWorkspaceSymbol` 的提供方参与工作区符号搜索 fan-out；导航仍按扩展名选择提供方。`registerProvider` 原子预留 id 和每个扩展名，注册无效或冲突时不发布任何内容；其 disposer 释放所有保留项。没有可用提供方时抛出 `LSP_UNAVAILABLE`，格式错误的响应使用结构化 `LspError` 代码。

```ts type-equiv
/**
 * A language-server backend registered on `ctx.lsp`. Each provider owns a stable {@link LspProviderId}
 * and an extension-to-language-id map. Providers that advertise `supportsWorkspaceSymbol` participate
 * in workspace-symbol fan-out; navigation providers are selected by their exclusive extensions.
 */
interface LspProvider {
  /** Stable provider identity, reserved atomically with the extension mappings. */
  readonly id: LspProviderId
  /** Lowercase leading-dot extension → LSP language id (e.g. `{ '.ts': 'typescript' }`). */
  readonly extensionToLanguage: Readonly<Record<string, string>>
  /** Whether this provider can answer `workspace/symbol`; capable providers are queried together. */
  readonly supportsWorkspaceSymbol?: boolean
  /**
   * Run one query. Navigation requests include a derived `languageId`; workspace-symbol requests do not.
   * @param request - the resolved provider query.
   * @param signal - optional cancellation; the provider stops its own work when it aborts.
   * @returns the normalized, closed-union result.
   */
  query(request: LspProviderQuery, signal?: AbortSignal): Promise<LspQueryResult>
}
```

```ts type-equiv
/**
 * The LSP capability seam (`ctx.lsp`). Owns provider registration/selection and normalized query
 * execution; workspace-symbol requests fan out to capable providers, while navigation selects by extension.
 */
interface LspService {
  /**
   * Register a provider, atomically reserving its id and every normalized extension. Any conflict
   * or invalid input publishes nothing and throws `LspError`; the returned disposer releases all
   * reservations. Disposed with the calling fiber.
   * @param provider - the backend to register.
   * @returns a synchronous disposer releasing the id and all extension reservations.
   */
  registerProvider(provider: LspProvider): () => void
  /**
   * Select by file extension for navigation, or fan out to every capable provider for workspace-symbol search.
   * @param request - the normalized query.
   * @param signal - optional cancellation forwarded to providers.
   * @returns the normalized, closed-union result.
   */
  query(request: LspQueryRequest, signal?: AbortSignal): Promise<LspQueryResult>
}
```

`LspProviderId` 是该 seam 的品牌化 id（来自 [dsh-brand](../../packages/util/brand) 的 `Branded<'LspProviderId'>`）；`LspError` 扩展 `HarnessError`，提供 `LSP_INVALID_PROVIDER`、`LSP_CONFLICT`、`LSP_UNAVAILABLE`、`LSP_DISPOSED`、`LSP_UNSUPPORTED_OPERATION` 和 `LSP_MALFORMED_RESPONSE` 等稳定错误码，调用方应按错误码路由，而不是解析 `message`。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — this section is byte-identical in both language sides of the page. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxlsp--lspservice"></a>

### `ctx.lsp` — `LspService`

The LSP capability seam (`ctx.lsp`). Owns provider registration/selection and normalized query execution; workspace-symbol requests fan out to capable providers, while navigation selects by extension.

```ts cordis-catalog
/**
 * Register a provider, atomically reserving its id and every normalized extension. Any conflict
 * or invalid input publishes nothing and throws `LspError`; the returned disposer releases all
 * reservations. Disposed with the calling fiber.
 * @param provider - the backend to register.
 * @returns a synchronous disposer releasing the id and all extension reservations.
 */
registerProvider(provider: LspProvider): () => void

/**
 * Select by file extension for navigation, or fan out to every capable provider for workspace-symbol search.
 * @param request - the normalized query.
 * @param signal - optional cancellation forwarded to providers.
 * @returns the normalized, closed-union result.
 */
query(request: LspQueryRequest, signal?: AbortSignal): Promise<LspQueryResult>
```

Source: [`packages/lsp/lsp/src/types.ts:121`](../../packages/lsp/lsp/src/types.ts)
<!-- END GENERATED cordis-surface -->
