# Tailscale Desktop (Linux)

A native desktop GUI for Tailscale on Linux, where the official client is CLI only.
Written in TypeScript with [GPUIX](https://gpuix.dev/) (React on Zed's GPU-rendered
GPUI, no webview) and compiled ahead-of-time to a single native executable with
`bun compile` (Bun 1.5).

> Unofficial project. Not affiliated with or endorsed by Tailscale Inc. "Tailscale" is a trademark of Tailscale Inc.

## Features

- Connection state (Running / Stopped / NeedsLogin …) with Connect / Disconnect
  (disconnect asks for a confirming second click).
- This device: name, Tailscale IPv4/IPv6 and MagicDNS name (click to copy), owner,
  tailnet, MagicDNS suffix, flags (exit node in use, shields up, SSH).
- Device list: online/offline, OS, owner, IP, direct vs DERP relay vs idle, last
  seen, exit-node capability, subnet routes, expired keys. Search (name, IP, OS,
  owner, tags) and filters (All / Online / Exit nodes). Expand a row for details,
  traffic counters, **Ping**, and **Use as exit node**.
- Exit node picker with "Allow local network access".
- Settings toggles: accept routes, accept DNS, shields up, Tailscale SSH.
- Accounts: list (`tailscale switch --list`), switch, log in (shows and opens the
  auth URL), log out.
- Diagnostics: netcheck (UDP, NAT, DERP latency bars), serve/funnel status, version.
- Live updates: subscribes to the LocalAPI IPN bus and also polls every 5 s.

## Install

Quick install of the latest release (Linux x64, glibc). Puts the binary in
`~/.local/bin` and a launcher in `~/.local/share/applications`:

```sh
curl -fsSL https://raw.githubusercontent.com/digiogithub/tailscale-desktop/main/install.sh | sh
```

Options: `VERSION=v0.1` for a specific release, `PREFIX=/usr/local` (run with
`sudo sh`) for a system-wide install, and `sh -s -- --uninstall` to remove it:

```sh
curl -fsSL https://raw.githubusercontent.com/digiogithub/tailscale-desktop/main/install.sh | sh -s -- --uninstall
```

Requirements: Linux x64 with Wayland or X11 and a GPU (Vulkan), a running `tailscaled`.
The binary is self-contained (no Bun or Node needed).

### Build from source

Requires Bun >= 1.5.

```sh
bun install
bun run build          # -> dist/tailscale-desktop
./dist/tailscale-desktop
```

## Permissions (important)

Reading status works for any user. Changing anything (connect, exit node,
toggles, switching accounts) is done through the `tailscale` CLI, and tailscaled
only accepts changes from root or the configured operator. If an action fails
with "access denied", the app shows the fix; run once:

```sh
sudo tailscale set --operator=$USER
```

## Usage / development

| Command | What it does |
| --- | --- |
| `bun run dev` | run from source against the local tailscaled |
| `bun run dev:fake` | run with the in-memory fake backend (safe to click everything) |
| `bun run check` | type-check (`bun check`) |
| `bun test` | unit tests (parsers, command building, fake backend, stub CLI) |
| `bun run build` / `build:trim` | AOT native binary (`--trim` is ~15% smaller) |
| `bun run smoke` / `smoke:bin` | open the window, wait for a painted frame with data, print `SMOKE_OK {...}` |

Environment variables: `TS_BACKEND=fake`, `TS_FAKE_DENY=1` (fake backend rejects
mutations with a permission error), `TAILSCALE_BIN`, `TAILSCALE_SOCKET`, `TS_VIEW`
(initial view: peers, exit, settings, accounts, diagnostics), `SMOKE=1`.

## Measured (2026-12-21, Bun 1.5.0, GPUIX 0.11.0, 25-peer tailnet)

| | size | first frame | first frame with data | RSS |
| --- | --- | --- | --- | --- |
| `dist/tailscale-desktop` | 135 MB | ~175 ms | ~265 ms | ~234 MB |
| `dist/tailscale-desktop-trim` | 117 MB | ~175 ms | ~265 ms | ~233 MB |
| `bun src/main.tsx` (production) | n/a | ~190 ms | ~280 ms | ~246 MB |
