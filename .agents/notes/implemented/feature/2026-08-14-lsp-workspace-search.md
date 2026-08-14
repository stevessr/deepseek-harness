# Agent Note: LSP workspace-symbol search

Status: implemented

English | [中文](2026-08-14-lsp-workspace-search.zh.md)

## Problem

The LSP capability supported only source-position navigation and hover requests. Models could not search the language server's indexed workspace for a named symbol, so cross-file discovery depended on textual filesystem search and lost semantic symbol identity.

## Decision

The LSP capability exposes `workspaceSymbol` as a query-only operation. Providers explicitly advertising `supportsWorkspaceSymbol` receive the request through `workspace/symbol`; the service fans out to every capable provider and combines successful symbol results. Navigation remains extension-selected and retains transient document open/close semantics.

The model-facing tool renders symbol names, numeric kinds, optional containers, and provider-relative `path:line:character` locations. Missing workspace-symbol capability returns `LSP_UNAVAILABLE`; malformed wire results use `LSP_MALFORMED_RESPONSE`. The canonical result retains all symbols while presentation limits remain consumer-local.

## Alternatives considered

**Require a source file and cursor for workspace search.** Rejected because `workspace/symbol` is a workspace query and does not require a transient document or language identifier.

**Select one provider by file extension.** Rejected because a workspace query can span languages and has no source extension; capable providers must participate together.

## Consequences

Semantic workspace search is available through the existing LSP capability and tool without exposing generic JSON-RPC. Providers must opt in explicitly, mixed-language workspaces can return results from multiple servers, and the consumer remains responsible for presentation limits.

## Testing

Focused LSP service, stdio translation, tool, and rendering tests cover the operation; incremental TypeScript builds cover `dsh-lsp`, `dsh-lsp-stdio`, and `dsh-tool-lsp`.
