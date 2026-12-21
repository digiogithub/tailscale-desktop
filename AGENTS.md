# AGENTS.md

Native Linux desktop client for Tailscale. Bun 1.5 + GPUIX 0.11 (React renderer for
GPUI), AOT compiled with `bun compile`.

## Layout

- `src/main.tsx` entry: picks the backend from env, mounts `App`, smoke mode (`SMOKE=1`).
- `src/backend/types.ts` model (`Snapshot`, `NodeInfo`, `Prefs`, `Action`) and the
  `Backend` interface. The UI depends only on this.
- `src/backend/parse.ts` pure parsers for tailscaled JSON and CLI text output.
- `src/backend/commands.ts` pure `Action` -> `tailscale` argv mapping.
- `src/backend/real.ts` LocalAPI (unix socket, GET only) + CLI fallback; mutations via CLI.
- `src/backend/fake.ts` in-memory backend seeded from `test/fixtures/*.json`.
- `src/ui/` `App.tsx` (views), `kit.tsx` (tokens + primitives), `useTailscale.ts` (state hook).
- `test/` bun tests; `test/stub/tailscale` fake CLI; `test/fixtures/` ANONYMISED JSON.
- `TIMING.md` development time log (do not edit past entries).

## Commands

`bun install`, `bun run check`, `bun test`, `bun run build`, `bun run build:trim`,
`bun run smoke`, `bun run smoke:bin`, `bun run dev:fake`.

## Conventions

- Every `<text>` needs an explicit `style.color` (GPUI does not inherit it): use `T` from `kit.tsx`.
- Optional `NativeRenderer` methods (e.g. `getDebugFrameOverlayStats`) must be called with `?.`.
- `bun compile` type-checks: keep `bun check` clean.
- JSON fixtures are imported statically so they are embedded in the binary.
- Pin `@gpuix/react` and `@gpuix/native` to the same exact version.
- Code, comments and docs in English.

## Safety rules (the developer machine is live on a tailnet)

- Against the real daemon only read-only calls: `status`, `ip`, `version`, `whois`,
  `exit-node list`, `switch --list`, `netcheck`, `serve status`, `funnel status`,
  `debug prefs`, `ping`, LocalAPI GET, `watch-ipn-bus`.
- Never run `up`, `down`, `set`, `login`, `logout`, `switch <id>`, `file cp/get`,
  serve/funnel changes, `cert`, or LocalAPI POST/PATCH/PUT/DELETE against the real
  daemon, and never click action buttons in an instance connected to it.
  Test mutations with `TS_BACKEND=fake` or `TAILSCALE_BIN=test/stub/tailscale`.
- No sudo, no system changes. Never commit real peer names, IPs or keys.

## Known limits

- `@gpuix/native` on Linux ships no `TestGpuixRenderer`, so `test/ui.test.tsx` is
  skipped there (`describe.if(hasNativeTestRenderer)`); it runs on macOS.
- Taildrop send is implemented in `commands.ts`/backends but has no UI yet.
- Clipboard uses `wl-copy`, `xclip` or `xsel` (first found).
