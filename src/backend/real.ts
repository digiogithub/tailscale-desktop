// Backend that talks to the local tailscaled.
// Reads: LocalAPI over the unix socket (no auth needed for GET status/prefs),
// falling back to the `tailscale` CLI. Writes: always through the CLI, so the
// daemon's own permission model (root / --operator) applies.
import { buildArgs } from "./commands";
import {
  extractAuthURL,
  extractJson,
  isPermissionError,
  parseNetcheck,
  parsePing,
  parseStatus,
  parseSwitchList,
} from "./parse";
import type { Action, ActionResult, Backend, NetcheckReport, PingResult, Snapshot } from "./types";

export interface RealBackendOptions {
  socket?: string;
  bin?: string;
  /** Kill CLI calls that take longer than this. */
  timeoutMs?: number;
  /** Extra environment for CLI calls (tests use it to drive the stub). */
  env?: Record<string, string>;
}

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

const LOCALAPI = "http://local-tailscaled.sock/localapi/v0";

export class RealBackend implements Backend {
  readonly name = "tailscaled";
  readonly socket: string;
  readonly bin: string;
  private timeoutMs: number;
  private env: Record<string, string | undefined>;

  constructor(opts: RealBackendOptions = {}) {
    this.socket = opts.socket ?? process.env.TAILSCALE_SOCKET ?? "/var/run/tailscale/tailscaled.sock";
    this.bin = opts.bin ?? process.env.TAILSCALE_BIN ?? "tailscale";
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.env = { ...process.env, ...opts.env };
  }

  async exec(args: string[], timeoutMs = this.timeoutMs): Promise<ExecResult> {
    const proc = Bun.spawn([this.bin, `--socket=${this.socket}`, ...args], {
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
      env: this.env,
    });
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    clearTimeout(timer);
    return { code, stdout, stderr };
  }

  private async localGet(path: string): Promise<unknown> {
    const res = await fetch(`${LOCALAPI}/${path}`, {
      unix: this.socket,
      headers: { "Sec-Tailscale": "localapi" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`LocalAPI ${path}: HTTP ${res.status} ${(await res.text()).trim()}`);
    return res.json();
  }

  async status(): Promise<Snapshot> {
    try {
      const [st, prefs] = await Promise.all([
        this.localGet("status"),
        this.localGet("prefs").catch(() => null),
      ]);
      return parseStatus(st, prefs, "localapi");
    } catch {
      const r = await this.exec(["status", "--json"]);
      if (r.code !== 0 && !r.stdout.trim()) throw new Error(r.stderr.trim() || `tailscale status exited ${r.code}`);
      const prefs = await this.exec(["debug", "prefs"])
        .then((p) => (p.code === 0 ? extractJson(p.stdout) : null))
        .catch(() => null);
      return parseStatus(JSON.parse(r.stdout), prefs, "cli");
    }
  }

  watch(onChange: () => void): () => void {
    let stopped = false;
    let ctrl: AbortController | null = null;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(onChange, 150);
    };
    const loop = async () => {
      while (!stopped) {
        ctrl = new AbortController();
        try {
          // mask=0: state, prefs and netmap changes only (no per-second engine stats).
          const res = await fetch(`${LOCALAPI}/watch-ipn-bus?mask=0`, {
            unix: this.socket,
            headers: { "Sec-Tailscale": "localapi" },
            signal: ctrl.signal,
          });
          if (!res.ok || !res.body) throw new Error(`watch-ipn-bus HTTP ${res.status}`);
          const reader = res.body.getReader();
          for (;;) {
            const { done } = await reader.read();
            if (done || stopped) break;
            fire();
          }
        } catch {
          // fall through to retry
        }
        if (!stopped) await Bun.sleep(3000);
      }
    };
    void loop();
    return () => {
      stopped = true;
      ctrl?.abort();
      if (debounce) clearTimeout(debounce);
    };
  }

  async run(action: Action): Promise<ActionResult> {
    const args = buildArgs(action);
    if (action.kind === "login") return this.login(args);
    const r = await this.exec(args, 60_000);
    const output = (r.stdout + r.stderr).trim();
    return {
      ok: r.code === 0,
      output,
      permissionDenied: r.code !== 0 && isPermissionError(output),
      authURL: extractAuthURL(output),
    };
  }

  /** `tailscale login` blocks until the browser flow ends: return as soon as it prints the URL. */
  private async login(args: string[]): Promise<ActionResult> {
    const proc = Bun.spawn([this.bin, `--socket=${this.socket}`, ...args], {
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
      env: this.env,
    });
    let output = "";
    const dec = new TextDecoder();
    const pump = async (stream: ReadableStream<Uint8Array>, onUrl: (u: string) => void) => {
      for await (const chunk of stream) {
        output += dec.decode(chunk);
        const url = extractAuthURL(output);
        if (url) onUrl(url);
      }
    };
    return new Promise<ActionResult>((resolve) => {
      let settled = false;
      const done = (r: ActionResult) => {
        if (!settled) {
          settled = true;
          resolve(r);
        }
      };
      const onUrl = (url: string) => done({ ok: true, output: output.trim(), permissionDenied: false, authURL: url });
      void pump(proc.stdout, onUrl);
      void pump(proc.stderr, onUrl);
      void proc.exited.then((code) =>
        done({
          ok: code === 0,
          output: output.trim(),
          permissionDenied: code !== 0 && isPermissionError(output),
        }),
      );
      setTimeout(() => {
        proc.kill();
        done({ ok: false, output: output.trim() || "login timed out", permissionDenied: false });
      }, 120_000);
    });
  }

  async accounts() {
    const r = await this.exec(["switch", "--list"]);
    const out = (r.stdout + r.stderr).trim();
    if (r.code !== 0) return { accounts: [], error: out, permissionDenied: isPermissionError(out) };
    return { accounts: parseSwitchList(r.stdout) };
  }

  async ping(target: string): Promise<PingResult> {
    const r = await this.exec(["ping", "-c", "1", "--timeout=5s", target], 10_000);
    return parsePing(r.stdout + r.stderr, r.code === 0);
  }

  async netcheck(): Promise<NetcheckReport> {
    const r = await this.exec(["netcheck", "--format=json"], 30_000);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `netcheck exited ${r.code}`);
    return parseNetcheck(extractJson(r.stdout));
  }

  async serveStatus(): Promise<string> {
    const r = await this.exec(["serve", "status"]);
    const out = (r.stdout + r.stderr).trim();
    return out || "No serve config";
  }
}
