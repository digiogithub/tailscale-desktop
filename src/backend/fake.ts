// In-memory backend for tests, UI development and demos (TS_BACKEND=fake).
// Starts from the anonymised fixture and applies actions to its own state.
import fixtureStatus from "../../test/fixtures/status.json";
import fixturePrefs from "../../test/fixtures/prefs.json";
import { buildArgs } from "./commands";
import { parseNetcheck, parseStatus } from "./parse";
import type {
  Account,
  Action,
  ActionResult,
  Backend,
  NetcheckReport,
  PingResult,
  Prefs,
  Snapshot,
} from "./types";

export interface FakeOptions {
  /** Every mutation fails with the operator permission error. */
  denyMutations?: boolean;
  latencyMs?: number;
}

export class FakeBackend implements Backend {
  readonly name = "fake";
  /** CLI argument vectors of every action run, for assertions. */
  readonly log: string[][] = [];
  private snap: Snapshot;
  private listeners = new Set<() => void>();
  private accountsList: Account[] = [
    { id: "a1b2", tailnet: "example.org", account: "alice@example.org", current: true },
    { id: "c3d4", tailnet: "personal.example", account: "alice@personal.example", current: false },
  ];

  constructor(private opts: FakeOptions = {}, base: Snapshot = parseStatus(fixtureStatus, fixturePrefs, "fake")) {
    this.snap = structuredClone(base);
  }

  private async delay() {
    if (this.opts.latencyMs) await Bun.sleep(this.opts.latencyMs);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private prefs(): Prefs {
    if (!this.snap.prefs) throw new Error("fake has no prefs");
    return this.snap.prefs;
  }

  async status(): Promise<Snapshot> {
    await this.delay();
    return structuredClone({ ...this.snap, fetchedAt: Date.now() });
  }

  watch(onChange: () => void): () => void {
    this.listeners.add(onChange);
    return () => this.listeners.delete(onChange);
  }

  async run(action: Action): Promise<ActionResult> {
    await this.delay();
    const args = buildArgs(action);
    this.log.push(args);
    if (this.opts.denyMutations) {
      return {
        ok: false,
        permissionDenied: true,
        output: "Access denied: prefs write access denied\n\nUse 'sudo tailscale " + args[0] + "'.",
      };
    }
    const p = this.prefs();
    let authURL: string | undefined;
    switch (action.kind) {
      case "up":
        this.snap.backendState = "Running";
        p.wantRunning = true;
        break;
      case "down":
        this.snap.backendState = "Stopped";
        p.wantRunning = false;
        break;
      case "login":
        authURL = "https://login.example.org/a/fake";
        break;
      case "logout":
        this.snap.backendState = "NeedsLogin";
        break;
      case "setExitNode": {
        const target = action.node
          ? this.snap.peers.find((n) => [n.id, n.shortName, n.dnsName, ...n.ips].includes(action.node!))
          : null;
        if (action.node && !target?.exitNodeOption) {
          return { ok: false, permissionDenied: false, output: `invalid value "${action.node}" for --exit-node` };
        }
        for (const n of this.snap.peers) n.exitNode = n === target;
        p.exitNodeID = target?.id ?? "";
        p.exitNodeAllowLANAccess = action.node ? action.allowLAN : false;
        break;
      }
      case "setToggle":
        if (action.key === "acceptRoutes") p.routeAll = action.value;
        if (action.key === "acceptDNS") p.corpDNS = action.value;
        if (action.key === "shieldsUp") p.shieldsUp = action.value;
        if (action.key === "ssh") p.runSSH = action.value;
        break;
      case "switchAccount":
        for (const a of this.accountsList) a.current = a.id === action.id;
        break;
      case "sendFile":
        break;
    }
    this.emit();
    return { ok: true, output: "", permissionDenied: false, authURL };
  }

  async accounts() {
    await this.delay();
    return { accounts: structuredClone(this.accountsList) };
  }

  async ping(target: string): Promise<PingResult> {
    await this.delay();
    return { ok: true, output: `pong from ${target} (100.64.1.2) via 203.0.113.2:41641 in 12ms`, via: "203.0.113.2:41641", latencyMs: 12 };
  }

  async netcheck(): Promise<NetcheckReport> {
    await this.delay();
    return parseNetcheck({
      UDP: true,
      IPv4: true,
      IPv6: false,
      PreferredDERP: 4,
      RegionLatency: { "4": 21_000_000, "1": 95_000_000, "9": 140_000_000 },
      GlobalV4: "203.0.113.50:41641",
    });
  }

  async serveStatus(): Promise<string> {
    return "No serve config";
  }
}
