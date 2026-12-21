import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildArgs, describeAction } from "../src/backend/commands";
import { FakeBackend } from "../src/backend/fake";
import {
  extractAuthURL,
  extractJson,
  filterPeers,
  isPermissionError,
  parseNetcheck,
  parsePing,
  parseStatus,
  parseSwitchList,
} from "../src/backend/parse";
import { RealBackend } from "../src/backend/real";
import { formatBytes, timeAgo } from "../src/util";
import status from "./fixtures/status.json";
import statusNeedsLogin from "./fixtures/status-needslogin.json";
import prefs from "./fixtures/prefs.json";

describe("parseStatus", () => {
  const snap = parseStatus(status, prefs, "fake", 0);

  test("top level", () => {
    expect(snap.backendState).toBe("Running");
    expect(snap.tailnetName).toBe("example.org");
    expect(snap.magicDNSSuffix).toBe("example.ts.net");
    expect(snap.magicDNSEnabled).toBe(true);
    expect(snap.health.length).toBe(1);
    expect(snap.peers.length).toBe(10);
  });

  test("self node", () => {
    expect(snap.self?.shortName).toBe("workstation");
    expect(snap.self?.dnsName).toBe("workstation.example.ts.net");
    expect(snap.self?.ips).toEqual(["100.64.1.1", "fd7a:115c:a1e0::1"]);
    expect(snap.self?.user?.loginName).toBe("alice@example.org");
  });

  test("peers: connection kind, exit options, last seen", () => {
    const by = Object.fromEntries(snap.peers.map((p) => [p.shortName, p]));
    expect(by.atlas!.connection).toBe("direct");
    expect(by.atlas!.exitNodeOption).toBe(true);
    expect(by.cedar!.connection).toBe("relay");
    expect(by.cedar!.relay).toBe("fra");
    expect(by.dune!.connection).toBe("idle");
    expect(by.atlas!.lastSeen).toBeNull(); // zero time
    expect(by.granite!.lastSeen).toBe("2026-12-16T10:00:00Z");
    expect(by.atlas!.subnetRoutes).toEqual([]); // own /32 and exit routes are not subnets
  });

  test("peers are sorted online first", () => {
    const firstOffline = snap.peers.findIndex((p) => !p.online);
    expect(snap.peers.slice(firstOffline).every((p) => !p.online)).toBe(true);
  });

  test("prefs", () => {
    expect(snap.prefs?.corpDNS).toBe(true);
    expect(snap.prefs?.routeAll).toBe(false);
    expect(snap.prefs?.exitNodeID).toBe("");
  });

  test("needs login and missing prefs", () => {
    const s = parseStatus(statusNeedsLogin, null, "cli");
    expect(s.backendState).toBe("NeedsLogin");
    expect(s.authURL).toContain("https://");
    expect(s.peers).toEqual([]);
    expect(s.prefs).toBeNull();
  });

  test("garbage in does not throw", () => {
    const s = parseStatus({ BackendState: "Weird", Peer: null }, null, "cli");
    expect(s.backendState).toBe("Unknown");
    expect(s.self).toBeNull();
  });
});

describe("filterPeers", () => {
  const peers = parseStatus(status, prefs, "fake").peers;
  test("by name, ip, os and owner", () => {
    expect(filterPeers(peers, "atl").map((p) => p.shortName)).toEqual(["atlas"]);
    expect(filterPeers(peers, "100.64.1.4").map((p) => p.shortName)).toEqual(["cedar"]);
    expect(filterPeers(peers, "windows").length).toBe(2);
    expect(filterPeers(peers, "bob@").length).toBeGreaterThan(0);
    expect(filterPeers(peers, "linux alice").every((p) => p.os === "linux")).toBe(true);
  });
  test("online / exit filters", () => {
    expect(filterPeers(peers, "", { onlineOnly: true }).length).toBe(6);
    expect(filterPeers(peers, "", { exitOnly: true }).map((p) => p.shortName).sort()).toEqual([
      "atlas",
      "boreal",
      "granite",
    ]);
  });
});

describe("CLI parsers", () => {
  test("switch --list", () => {
    const a = parseSwitchList(
      "ID    Tailnet           Account\na1b2  example.org       alice@example.org*\nc3d4  personal.example  alice@personal.example\n",
    );
    expect(a).toEqual([
      { id: "a1b2", tailnet: "example.org", account: "alice@example.org", current: true },
      { id: "c3d4", tailnet: "personal.example", account: "alice@personal.example", current: false },
    ]);
  });
  test("ping", () => {
    const r = parsePing("pong from atlas (100.64.1.2) via 203.0.113.2:41641 in 23ms\n", true);
    expect(r.latencyMs).toBe(23);
    expect(r.via).toBe("203.0.113.2:41641");
    expect(parsePing("timeout", false).ok).toBe(false);
  });
  test("netcheck json with log prefix", () => {
    const raw = extractJson('# Warning: not stable\n2026/12/21 portmap: x\n{"UDP":true,"RegionLatency":{"2":50000000,"1":10000000},"PreferredDERP":1}');
    const n = parseNetcheck(raw);
    expect(n.udp).toBe(true);
    expect(n.regions.map((r) => r.id)).toEqual(["1", "2"]);
    expect(n.regions[0]!.latencyMs).toBe(10);
  });
  test("permission errors and auth URL", () => {
    expect(isPermissionError("Access denied: prefs write access denied")).toBe(true);
    expect(isPermissionError("To not require root, use 'sudo tailscale set --operator=$USER' once.")).toBe(true);
    expect(isPermissionError("invalid value for --exit-node")).toBe(false);
    expect(extractAuthURL("To authenticate, visit:\n\n\thttps://login.example.org/a/x1\n")).toBe(
      "https://login.example.org/a/x1",
    );
  });
});

describe("buildArgs", () => {
  test("mutations map to tailscale set / up / down", () => {
    expect(buildArgs({ kind: "up" })).toEqual(["up"]);
    expect(buildArgs({ kind: "down" })).toEqual(["down"]);
    expect(buildArgs({ kind: "setToggle", key: "acceptRoutes", value: true })).toEqual(["set", "--accept-routes=true"]);
    expect(buildArgs({ kind: "setToggle", key: "shieldsUp", value: false })).toEqual(["set", "--shields-up=false"]);
    expect(buildArgs({ kind: "setToggle", key: "acceptDNS", value: false })).toEqual(["set", "--accept-dns=false"]);
    expect(buildArgs({ kind: "setToggle", key: "ssh", value: true })).toEqual(["set", "--ssh=true"]);
    expect(buildArgs({ kind: "setExitNode", node: "100.64.1.2", allowLAN: true })).toEqual([
      "set",
      "--exit-node=100.64.1.2",
      "--exit-node-allow-lan-access=true",
    ]);
    expect(buildArgs({ kind: "setExitNode", node: null, allowLAN: true })).toEqual([
      "set",
      "--exit-node=",
      "--exit-node-allow-lan-access=false",
    ]);
    expect(buildArgs({ kind: "switchAccount", id: "a1b2" })).toEqual(["switch", "a1b2"]);
    expect(buildArgs({ kind: "sendFile", path: "/tmp/a b.txt", target: "atlas" })).toEqual([
      "file",
      "cp",
      "/tmp/a b.txt",
      "atlas:",
    ]);
    expect(describeAction({ kind: "down" })).toBe("tailscale down");
  });
  test("rejects suspicious ids", () => {
    expect(() => buildArgs({ kind: "switchAccount", id: "--force" + " x" })).toThrow();
    expect(() => buildArgs({ kind: "sendFile", path: "/x", target: "a:b" })).toThrow();
  });
});

describe("FakeBackend", () => {
  test("actions mutate state and are logged", async () => {
    const fb = new FakeBackend();
    let changes = 0;
    fb.watch(() => changes++);
    await fb.run({ kind: "setExitNode", node: "100.64.1.2", allowLAN: true });
    let s = await fb.status();
    expect(s.peers.find((p) => p.exitNode)?.shortName).toBe("atlas");
    expect(s.prefs?.exitNodeAllowLANAccess).toBe(true);
    await fb.run({ kind: "down" });
    s = await fb.status();
    expect(s.backendState).toBe("Stopped");
    expect(changes).toBe(2);
    expect(fb.log).toEqual([
      ["set", "--exit-node=100.64.1.2", "--exit-node-allow-lan-access=true"],
      ["down"],
    ]);
  });
  test("non exit-node peer is rejected", async () => {
    const r = await new FakeBackend().run({ kind: "setExitNode", node: "100.64.1.5", allowLAN: false });
    expect(r.ok).toBe(false);
  });
  test("deny mode reports permission problem", async () => {
    const r = await new FakeBackend({ denyMutations: true }).run({ kind: "up" });
    expect(r.ok).toBe(false);
    expect(r.permissionDenied).toBe(true);
  });
});

describe("RealBackend against stub CLI (no tailscaled)", () => {
  const dir = mkdtempSync(join(tmpdir(), "ts-desktop-test-"));
  const log = join(dir, "argv.log");
  const stub = join(import.meta.dir, "stub", "tailscale");
  const nosock = join(dir, "missing.sock"); // forces CLI fallback, never hits the real daemon
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const mk = (mode = "ok") =>
    new RealBackend({ bin: stub, socket: nosock, timeoutMs: 5000, env: { STUB_LOG: log, STUB_MODE: mode } });

  test("status falls back to CLI", async () => {
    const s = await mk().status();
    expect(s.source).toBe("cli");
    expect(s.peers.length).toBe(10);
    expect(s.prefs?.corpDNS).toBe(true);
  });

  test("mutation success and permission failure", async () => {
    const ok = await mk().run({ kind: "setToggle", key: "acceptRoutes", value: true });
    expect(ok.ok).toBe(true);
    const denied = await mk("deny").run({ kind: "up" });
    expect(denied.ok).toBe(false);
    expect(denied.permissionDenied).toBe(true);
    const lines = readFileSync(log, "utf8").trim().split("\n");
    expect(lines).toContain(`--socket=${nosock} set --accept-routes=true`);
    expect(lines).toContain(`--socket=${nosock} up`);
  });

  test("login returns as soon as the URL is printed", async () => {
    const t = performance.now();
    const r = await mk().run({ kind: "login" });
    expect(r.authURL).toBe("https://login.example.org/a/stub123");
    expect(performance.now() - t).toBeLessThan(5000);
  });

  test("accounts and ping", async () => {
    const b = mk();
    expect((await b.accounts()).accounts.length).toBe(2);
    expect((await b.ping("atlas")).latencyMs).toBe(23);
  });
});

describe("util", () => {
  test("timeAgo / formatBytes", () => {
    const now = Date.parse("2026-12-21T10:00:00Z");
    expect(timeAgo(null)).toBe("never");
    expect(timeAgo("2026-12-21T09:30:00Z", now)).toBe("30m ago");
    expect(timeAgo("2026-12-16T10:00:00Z", now)).toBe("5d ago");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(123456789)).toBe("118 MiB");
  });
});
