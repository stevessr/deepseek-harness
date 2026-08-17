# Agent Note: Proposed Wayland computer-use capability

Status: proposed

English | [中文](2026-08-16-computer-use-wayland-plan.zh.md)

## Problem

DeepSeek Harness has no screenshot or input-injection capability on Wayland hosts. An agent cannot see screen contents or drive a GUI, so any task that needs desktop interaction falls outside the harness. Before building it, this note records the feasibility research and proposed integration shape for adding desktop computer-use (screenshot + input injection) on Wayland, and defines the package seams, tool contracts, and build constraints that would let it ship as a first-class optional capability similar to `web/` or `lsp/`. It is proposed, not implemented.

## Proposal

### Feasibility assessment

World-state capture (screenshots): full-frame or region screenshot is feasible via `grim` with shell/subprocess execution. The xdg-desktop-portal ScreenCast path is viable on GNOME and Sway/KDE but less trustworthy for headless automation because the portal may prompt for confirmation. A compositor-specific IPC layer (e.g. `swaymsg` for Sway, `kdotool` for KDE) is not generic enough for a single provider.

Input injection: keyboard input via `wtype` is the safest "pure Wayland" path for compositors that expose `virtual-keyboard`. Mouse simulation is harder — Wayland's event model is sea-of-widgets rather than X11's global pointer warp+click; `wtype` cannot do pointer. `ydotool` bypasses the compositor at uinput and therefore works on GNOME/KDE/Sway, but needs root-like privilege and a long-running `ydotoold` daemon. Mouse automation without `ydotool` would need compositor-specific extensions.

Verdict: screen capture is straightforward. Deterministic mouse+keyboard automation on arbitrary Wayland compositors is not generic today; the provider layer must select the best available backend per session, with loud failures when the requested action backend is unavailable.

### DSH integration surface

Add a new `desktop` capability family under `packages/desktop/`, modeled on `packages/web/` and `packages/lsp/`.

```
packages/desktop/
  desktop/          Service Definition (`ctx.desktop`)
  desktop-local/    Local provider over subprocess + shell env
  desktop-remote/   (deferred) E2B or SSH remote runtime
  tool-desktop/     Model-facing tools
```

No change to `agent-loop`, `session`, or `core` packages is required; the seam registers its own `ctx.desktop` service and model tools, exactly like `ctx.web`.

Proposed Service Definition (owned by `packages/desktop/desktop/src/index.ts`): a branded session id (`DesktopSessionId`), provider registration for capture and input backends, per-session bindings to a display server (Wayland by default; X11 fallback possible), and enumerating available capabilities so consumers can refuse unsupported operations before execution.

Proposed vocabulary (initial):

```ts
type DesktopCaptureBackend = 'grim' | 'portal' | 'x11-legacy'
type DesktopInputBackend = 'wtype' | 'ydotool' | 'x11-legacy'
type DesktopPointerButton = 'left' | 'right' | 'middle'

interface DesktopRegion {
  x: number
  y: number
  width: number
  height: number
}

interface DesktopCaptureRequest {
  region?: DesktopRegion
  format?: 'png' | 'jpeg'
  maxBytes?: number
}

interface DesktopCaptureResult {
  mimeType: string
  bytes: number
}

interface DesktopTypeRequest {
  text: string
}

interface DesktopKeyRequest {
  keys: Array<{ key: string; pressed: boolean }>
}

interface DesktopPointerRequest {
  x: number
  y: number
  button?: DesktopPointerButton
  clickCount?: number
}
```

The local provider (`desktop-local`) delegates to `ctx.subprocess.spawn()` to run `grim`, `wtype`, `ydotool`; `ctx.shell` for environment collection (`DSH_*`); and `ctx.fs` only for optional spill files when capture exceeds the in-memory budget. It probes capabilities eagerly at mount: which binaries are present, which `$XDG_RUNTIME_DIR`/wayland sockets exist, and whether `ydotoold` is reachable; registers a composite `DesktopProvider` exposing the available capture+input combinations; and forces no single backend, leaving selection to consumers.

Proposed model-facing tools (`tool-desktop`):

| Tool | Args | Description |
|---|---|---|
| `desktop_capture_screen` | `format?`, `maxBytes?` | Capture full primary Wayland output to image bytes. |
| `desktop_capture_region` | `x`, `y`, `width`, `height`, `format?` | Capture a compositor-layout region. |
| `desktop_type` | `text` | Type text via active keyboard backend. |
| `desktop_key` | `key` | Press/release a key (e.g. Return, Escape). |
| `desktop_pointer_move` | `x`, `y` | Move pointer; loud error if backend cannot synthesize pointer events. |
| `desktop_pointer_click` | `x`, `y`, `button?`, `count?` | Move and click; loud error if pointer backend unavailable. |

Tools do not talk to the provider directly; they go through `ctx.desktop` and therefore share the same env, sandbox, and signal semantics as any other consumer. The `defineTool` `output.schema` returns `{ mimeType, bytes, width?, height?, readable? }` or equivalent; the generic `render()` emits a text summary with `[image]` placeholder and base64 attachment for the message transcript, preserving width/height metadata for downstream vision-capable consumers.

### Security and policy

Capturing the screen and injecting input are the two highest-trust operations the host can perform on behalf of an agent. DSH's existing trust boundary is the session executing user; computer-use widens it to arbitrary screen contents and input events.

| Risk | Mitigation |
|---|---|
| Screen capture leaks credentials, private windows, MFA prompts | Treat captured bytes as attachment-bound only; do not persist in session log. Require explicit use. |
| Input injection overrides user intent | Tool calls are already approval-gated by `dsh-interaction`; the desktop seam does not bypass approval. |
| `ydotool` requires root/uinput group | Fail loud when `ydotoold` is not reachable. Expose no fallback to `sudo` or setuid. |
| Wayland seat hijack (virtual-keyboard to other windows) | `wtype` targets the active seat; the agent must already own user attention. Document this limitation explicitly. |
| Sandboxed executions (flatpak/wrap) | Desktop capability inside sandbox is restricted by portal; local provider runs unsandboxed through `ctx.subprocess`, same as `tool-bash` with wide permissions or configured ssh. |

Desktop tools should not advertise `sandbox_permissions` themselves; they should fail closed when the host execution environment denies screen/input access, avoiding prompting users into widening the sandbox to grant screenshot capabilities. The `desktop-local` provider can probe env at mount and expose a `DesktopCapabilities` value; `tool-desktop` renders this as a prompt-section hint when no backend is usable.

### Build and dependency constraints

No new native addons under `native/`; reuse `ctx.subprocess` (already owns node-pty/spawn). Optional OS-level dependencies (`grim`, `wtype`, `ydotool`, and the `ydotoold` daemon) are declared as optional dependencies or validated at runtime; missing ones degrade provider selection rather than breaking the package. Avoid an X11 fallback unless there is a concrete customer signal; adding X11-only paths widens the test matrix and grants a false sense of portability. Typecheck and unit tests must continue to pass on macOS/Windows runners where these binaries are absent, using capability-probe mocks in tests rather than requiring the binaries in CI.

## Alternatives considered

- **Capture screens via xdg-desktop-portal ScreenCast.** Rejected because the portal may prompt for confirmation and D-Bus session ownership makes it awkward for headless automation; `grim` captures directly via the compositor protocol, better suited to automated tool use.
- **Input via `wtype` only.** Rejected because it is keyboard-only with no pointer, and Wayland's event model has no global pointer warp; mouse automation without `ydotool` needs compositor-specific extensions that fragment the seam.
- **Add an X11 fallback now.** Rejected absent a concrete customer signal; X11-only paths widen the test matrix and grant a false sense of portability.
- **Bundle the desktop capability into `dsh-web-app`.** Rejected because `web-app` should not assume a display is available; a new `dsh-desktop` bundle lets it mount optionally on hosts that have a display.

## Acceptance criteria

- A new `desktop` capability family (`packages/desktop/`) lands modeled on `web/` and `lsp/`, with a Service Definition, local provider, and model-facing tools, and requires no change to `agent-loop`, `session`, or `core`.
- The provider layer selects the best available capture and input backend per session and fails loud when the requested action's backend is unavailable.
- Screen capture works via `grim`; keyboard input works via `wtype` or `ydotool`; pointer input either lands a compositor-specific backend or is explicitly recorded as deferred.
- Typecheck and unit tests continue to pass on macOS/Windows runners where these binaries are absent, using capability-probe mocks rather than requiring real binaries.
- Captured bytes are treated as attachment-bound only and not persisted to the session log; input injection does not bypass the `dsh-interaction` approval gate.

## Risks

- Deterministic mouse+keyboard automation has no generic solution across arbitrary Wayland compositors today; pointer input may remain deferred, leaving the seam incomplete for compositors like GNOME/Mutter that lag `virtual-keyboard` exposure.
- `ydotool` needs root-like privilege and a long-running daemon, widening the existing trust boundary; no fallback to `sudo` or setuid is exposed, and it fails loud when `ydotoold` is unreachable.
- Wayland security invariants differ across compositors; GNOME's "Remote Desktop" portal and Sway's no-feedback input model require separate test hosts, widening the CI verification surface.
- Multi-monitor selection is not modeled yet and the initial implementation targets the primary output only; model-native vision handles on-screen text extraction, so OCR is out of scope for the capability seam.
