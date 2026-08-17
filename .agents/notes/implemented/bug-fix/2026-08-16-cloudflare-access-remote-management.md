# Agent Note: Cloudflare Access authenticated remote management over tunnels

Status: implemented

English | [中文](2026-08-16-cloudflare-access-remote-management.zh.md)

## Problem

The web GUI host pins every management-ish `/api` method — `settings.*`, `credentials.*`, `mcp.oauth`, `mcp.reconnect`, `mcp.logout`, `mcp.setToolEnabled`, `agentPreset.read`, `agentPreset.copy`, `agentPreset.remove`, `llm.discoverModels` — to a loopback authority, because `settings.describe` reads every exposed namespace's configuration, `credentials.describe` reports whether an arbitrary environment-variable name is configured and where from, and `llm.discoverModels` makes the host issue a GET to a caller-chosen URL. They are reconnaissance and host-side actions no anonymous caller should reach. Before this change the only escape from loopback was none: a tunnel operator who started `dsh web --host 0.0.0.0 --trusted-host dsh.stevessr.eu.org` saw ordinary `/api` calls pass the Host fence but every privileged POST return `403 forbidden`, with the model catalog, quota, and other ordinary surfaces working and the management plane dead. The fence and the management pin were both correct individually; what was missing was an authentication channel that lets a trusted remote identity reach the management plane without widening it to anyone who can resolve the tunnel hostname.

## Decision

The privileged method list splits into two authority classes:

- **loopback-only methods** (`host.pickDirectory`, `host.openPath`, `settings.openDocument`, `agentPreset.openDocument`) — native desktop actions on the host machine; management origin doesn't change that a tunnel browser cannot click a local file dialog.
- **management methods** — the rest of the privileged list — reach the bridge when the request is loopback (loopback is already incorruptible) **or** passes the same Host fence against `trustedHosts` **and** the authorizer accepts the asserted identity.

`isManagementRequestAuthorized` runs the authorizer only after the Host fence has already bound the request; the authorizer fails closed (any JWT error returns false, no detail leak), and a deployment with no `cloudflareAccess` keeps the prior loopback-only behavior, so an ordinary local start gains nothing and loses nothing.

The host injects `<meta name="dsh-management-auth" content="cloudflare-access">` into the served index when an authorizer is configured, and the wire client publishes `canManageHost: isLoopback || hasRemoteManagement`, read from that meta. The settings pages use `canManageHost` instead of `isLoopback`, so a tunnel browser with a valid Access session can write settings and credentials while a tunnel browser without one renders read-only — symmetric with the host-side gate rather than a second source of truth.

The manifest link in `apps/web/index.html` carries `crossorigin="use-credentials"` so the browser includes its Access session cookie when Cloudflare Access redirects the manifest to its login challenge, fixing the cross-origin credential redelivery that the CORS-blocked manifest redirect surfaced.

The web command-line provider gains `--cloudflare-access-team` and `--cloudflare-access-audience` flags and a `DSH_CLOUDFLARE_ACCESS_TEAM` / `DSH_CLOUDFLARE_ACCESS_AUDIENCE` env fallback, resolved by `resolveCloudflareAccess` with a single precedence: a flag pair beats the env pair; any partial or mixed-source configuration fails loudly via `program.error` before the service publishes, matching the existing "misconfiguration fails loud" rule.

The resolved identity flows from `webStartup` through the `webRuntime` glue row (`resolveLanTrust` passes `cloudflareAccess` through unchanged alongside the bind-derived LAN trust snapshot) into the `connection` row's `cloudflareAccess` config, which the `dsh-client-connection` plugin reads to build the authorizer. A plain loopback start leaves the field absent at every layer, so the authorizer never mounts.

## Alternatives considered

### Why not widen `trustedHosts` to authorize management?

A `trustedHosts` entry is a DNS-rebinding fence, not an authentication boundary; its own comment says so. Authorizing `settings.describe` over a tunnel by listing the tunnel host would hand reconnaissance (every settings namespace) and host-side fetch (`llm.discoverModels`) to anyone who can resolve `dsh.stevessr.eu.org`. The authorizer exists precisely to close that hole, not to widen the fence into a second one.

### Why not ship the flags only (no env fallback)?

A tunnel deployment is typically started from a systemd unit or a shell rc that already exports `DSH_*` values; spelling the team and audience on every `dsh web` invocation invites drift between the running service and the Access application pinned in the tunnel config. The env pair is an opt-in equivalent of the existing `DSH_PERMISSION_MODE` / `DSH_TELEMETRY_MODE` composition seams, and a flag still beats it, so history and `--help` stay legitimate.

### Why not a generic bearer-token auth layer?

Token minting, storage, rotation, and revocation are a real product surface; Cloudflare Access already owns identity, device posture, and audit for the tunnel. Reusing its JWT assertion keeps the host stateless (no user store, no session table) and keeps the verification surface to one signature check against a rotating JWKS.

### Why keep native desktop methods loopback-only even with management auth?

`host.openPath` and the `openDocument` presets drive the desktop the host process owns; a tunnel browser cannot interact with a native file picker or a launched editor, and authorizing the call would let a remote user pop a native dialog no one is there to answer. The loopback pin reflects the channel, not the trust level.

## Consequences

A tunnel deployment that wants the management plane starts with both flags (or both env vars) set to a Cloudflare Access application guarding the tunnel hostname and configures the tunnel's egress or Cloudflare Access to forward `Cf-Access-Jwt-Assertion` and the session cookie to the origin. Ordinary methods keep the same behavior; management methods reachable over loopback keep the same behavior; management methods over a trusted host return 403 without a valid assertion. A deployment without `cloudflareAccess` is byte-identical in behavior to before, so a local `dsh web` start is unaffected.

The browser's manifest load now carries `crossorigin="use-credentials`; under Cloudflare Access the manifest is fetched with the session cookie so the redirect into the Access login challenge is consistent with the page's own session. The PWA install metadata stays otherwise unchanged.

The `authorization` flag in the connection row's `cloudflareAccess` config is the deployment's only commit-required assertion of identity; misconfiguration fails at load (malformed team domain or audience) or at request time (invalid, expired, or wrong-issuer assertion), never silently.

## Testing

`packages/client/connection/tests/cloudflare-access.host.spec.ts` covers the authorizer: a current assertion for the configured issuer and audience is accepted; missing, malformed, wrong-issuer, wrong-audience, and expired assertions fail closed; Node-style headers and Fetch-style headers both work; malformed deployment identity (`teamDomain` not a bare `*.cloudflareaccess.com`, empty or padded `audience`) throws at construction.

`packages/client/connection/tests/node-half.host.spec.ts` "accepts verified Access identity for management but keeps native desktop methods on loopback" mounts the fence with a stubbed JWKS, asserts the `dsh-management-auth` meta injection, that `settings.describe` 403s without the assertion and 200s (404 from the empty proxy) with a valid one, and that `host.openPath` stays 403 even with a valid assertion.

`packages/bundle/web-app/tests/startup.spec.ts` covers the flag pair, the env pair, flag-beats-env, the flag-only and env-only partial-pair rejections, and the mixed-source (flag team + env audience) rejection. `apps/web/tests/pwa-manifest.e2e.ts` pins the `crossorigin="use-credentials"` attribute on the built `index.html`.
