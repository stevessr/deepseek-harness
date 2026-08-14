# LSP navigation

English | [中文](lsp.zh.md)

The LSP seam — a [capability seam](../../.agents/notes/implemented/architecture/2026-07-15-lsp-capability-seam.md) exposing semantic code navigation on one `ctx.lsp` service, split across packages: Service Definition ([dsh-lsp](../../packages/lsp/lsp), `ctx.lsp` + the provider registry), a generic Service Provider ([dsh-lsp-stdio](../../packages/lsp/lsp-stdio), a configured stdio language-server host), and Consumer ([dsh-tool-lsp](../../packages/lsp/tool-lsp), the `lsp` tool schema). LSP is **one optional capability**, not part of the agent-loop spine — so its vocabulary lives here, not in [core.md](core.md). A provider swap does not change how the model asks for navigation.

Source: [`packages/lsp/lsp/src/types.ts`](../../packages/lsp/lsp/src/types.ts)

## Operations and coordinates

The seam and model expose five semantic queries; the union is closed, so adding one is a compile-enforced change across the seam, providers, and the tool. Positions and ranges are zero-based UTF-16, matching the protocol; the model-facing tool owns the one-based cursor convention and converts on the way in and out. `workspaceSymbol` searches the provider-indexed workspace by query and has no file or cursor.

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

## Request

Navigation requests carry `filePath` and a zero-based cursor; workspace-symbol requests carry a non-empty `query` and intentionally have no file or cursor. Every request carries `workspaceRoot`; `languageId` is provider-derived only for navigation's transient document. Consumers own timeouts and result limits, so no field needs implementation defaulting.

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

## Result
A closed discriminated union: navigation operations normalize to `locations`, workspace search normalizes to `symbols`, and `hover` to content or `null`. Consumers `switch` on `kind` to exhaustiveness so a new arm breaks compilation until handled. Location-bearing variants carry `resolvedWorkspaceUri`, the provider's canonical workspace `file:` URI. A caller relativizing location URIs uses that coordinate rather than applying host-platform path rules to the possibly-symlinked request root.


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

## Provider and service

A provider owns a stable branded `id` and an exclusive lowercase leading-dot extension map. Providers advertising `supportsWorkspaceSymbol` participate in workspace-symbol fan-out; navigation selection remains per extension and order-independent. `registerProvider` reserves the id and every extension atomically — an invalid or conflicting registration publishes nothing — and its disposer releases all reservations. No capable provider throws `LSP_UNAVAILABLE`; malformed responses use structured `LspError` codes. The seam exposes no protocol types, process/document controls, or generic JSON-RPC escape hatch.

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

`LspProviderId` is the seam's branded id (`Branded<'LspProviderId'>` from [dsh-brand](../../packages/util/brand)); `LspError` extends `HarnessError` with stable codes such as `LSP_INVALID_PROVIDER`, `LSP_CONFLICT`, `LSP_UNAVAILABLE`, `LSP_DISPOSED`, `LSP_UNSUPPORTED_OPERATION`, and `LSP_MALFORMED_RESPONSE`, which callers route on instead of parsing `message`.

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
