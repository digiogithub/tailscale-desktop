// Pure parsers: raw tailscaled JSON (LocalAPI or `tailscale ... --json`) -> model types.
import type {
  Account,
  BackendState,
  NetcheckReport,
  NodeInfo,
  PingResult,
  Prefs,
  Snapshot,
  UserInfo,
} from "./types";

type Json = Record<string, unknown>;

const ZERO_TIME = "0001-01-01T00:00:00Z";
const STATES: BackendState[] = [
  "NoState",
  "NeedsLogin",
  "NeedsMachineAuth",
  "Stopped",
  "Starting",
  "Running",
  "InUseOtherUser",
];

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function bool(v: unknown): boolean {
  return v === true;
}
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function obj(v: unknown): Json {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
}
function time(v: unknown): string | null {
  const s = str(v);
  return !s || s.startsWith("0001-01-01") || s === ZERO_TIME ? null : s;
}

export function parseBackendState(v: unknown): BackendState {
  return STATES.includes(v as BackendState) ? (v as BackendState) : "Unknown";
}

function parseUsers(raw: unknown): Map<number, UserInfo> {
  const out = new Map<number, UserInfo>();
  for (const [k, v] of Object.entries(obj(raw))) {
    const u = obj(v);
    const id = num(u.ID) || Number(k);
    out.set(id, { id, loginName: str(u.LoginName), displayName: str(u.DisplayName) });
  }
  return out;
}

const EXIT_ROUTES = new Set(["0.0.0.0/0", "::/0"]);

export function parseNode(raw: unknown, users: Map<number, UserInfo>): NodeInfo {
  const n = obj(raw);
  const dnsName = str(n.DNSName).replace(/\.$/, "");
  const ips = strArr(n.TailscaleIPs);
  const own = new Set(ips.map((ip) => (ip.includes(":") ? `${ip}/128` : `${ip}/32`)));
  const routes = [...strArr(n.PrimaryRoutes), ...strArr(n.AllowedIPs)].filter(
    (r) => !own.has(r) && !EXIT_ROUTES.has(r),
  );
  const curAddr = str(n.CurAddr);
  const relay = str(n.Relay);
  const active = bool(n.Active);
  return {
    id: str(n.ID) || String(num(n.NodeID)),
    publicKey: str(n.PublicKey),
    hostName: str(n.HostName),
    dnsName,
    shortName: dnsName.split(".")[0] || str(n.HostName),
    os: str(n.OS),
    ips,
    online: bool(n.Online),
    active,
    connection: curAddr ? "direct" : active ? "relay" : "idle",
    relay,
    curAddr,
    exitNode: bool(n.ExitNode),
    exitNodeOption: bool(n.ExitNodeOption),
    lastSeen: time(n.LastSeen),
    rxBytes: num(n.RxBytes),
    txBytes: num(n.TxBytes),
    user: users.get(num(n.UserID)) ?? null,
    subnetRoutes: [...new Set(routes)],
    expired: bool(n.Expired),
    keyExpiry: time(n.KeyExpiry),
    tags: strArr(n.Tags),
  };
}

export function parsePrefs(raw: unknown): Prefs {
  const p = obj(raw);
  return {
    controlURL: str(p.ControlURL),
    wantRunning: bool(p.WantRunning),
    routeAll: bool(p.RouteAll),
    corpDNS: bool(p.CorpDNS),
    shieldsUp: bool(p.ShieldsUp),
    runSSH: bool(p.RunSSH),
    exitNodeID: str(p.ExitNodeID),
    exitNodeIP: str(p.ExitNodeIP),
    exitNodeAllowLANAccess: bool(p.ExitNodeAllowLANAccess),
    hostname: str(p.Hostname),
    advertiseRoutes: strArr(p.AdvertiseRoutes),
  };
}

/** Sort: exit node in use first, then online, then active, then by name. */
export function sortPeers(peers: NodeInfo[]): NodeInfo[] {
  return [...peers].sort(
    (a, b) =>
      Number(b.exitNode) - Number(a.exitNode) ||
      Number(b.online) - Number(a.online) ||
      Number(b.active) - Number(a.active) ||
      a.shortName.localeCompare(b.shortName),
  );
}

export function parseStatus(
  raw: unknown,
  prefsRaw: unknown | null,
  source: Snapshot["source"],
  now = Date.now(),
): Snapshot {
  const s = obj(raw);
  const users = parseUsers(s.User);
  const tailnet = obj(s.CurrentTailnet);
  const selfRaw = s.Self;
  return {
    version: str(s.Version),
    backendState: parseBackendState(s.BackendState),
    authURL: str(s.AuthURL),
    self: selfRaw ? parseNode(selfRaw, users) : null,
    peers: sortPeers(Object.values(obj(s.Peer)).map((p) => parseNode(p, users))),
    tailnetName: str(tailnet.Name),
    magicDNSSuffix: str(tailnet.MagicDNSSuffix) || str(s.MagicDNSSuffix),
    magicDNSEnabled: bool(tailnet.MagicDNSEnabled),
    health: strArr(s.Health),
    prefs: prefsRaw == null ? null : parsePrefs(prefsRaw),
    source,
    fetchedAt: now,
  };
}

/** Case-insensitive filter over name, DNS name, IPs, OS, and owner. */
export function filterPeers(
  peers: NodeInfo[],
  query: string,
  opts: { onlineOnly?: boolean; exitOnly?: boolean } = {},
): NodeInfo[] {
  const q = query.trim().toLowerCase();
  return peers.filter((p) => {
    if (opts.onlineOnly && !p.online) return false;
    if (opts.exitOnly && !p.exitNodeOption) return false;
    if (!q) return true;
    const hay = [p.shortName, p.dnsName, p.hostName, p.os, ...p.ips, p.user?.loginName ?? "", ...p.tags]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((term) => hay.includes(term));
  });
}

export function parseNetcheck(raw: unknown): NetcheckReport {
  const r = obj(raw);
  const regions = Object.entries(obj(r.RegionLatency))
    .map(([id, ns]) => ({ id, latencyMs: num(ns) / 1e6 }))
    .sort((a, b) => a.latencyMs - b.latencyMs);
  return {
    udp: bool(r.UDP),
    ipv4: bool(r.IPv4),
    ipv6: bool(r.IPv6),
    mappingVariesByDestIP: bool(r.MappingVariesByDestIP),
    upnp: bool(r.UPnP),
    pmp: bool(r.PMP),
    pcp: bool(r.PCP),
    preferredDERP: num(r.PreferredDERP),
    regions,
    globalV4: str(r.GlobalV4),
  };
}

/** `tailscale netcheck --format=json` prefixes log lines; extract the JSON object. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in output");
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * `tailscale switch --list` output:
 *   ID    Tailnet         Account
 *   abcd  example.org     alice@example.org*
 */
export function parseSwitchList(text: string): Account[] {
  const lines = text.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const header = lines.findIndex((l) => /^ID\s+Tailnet\s+Account/i.test(l.trim()));
  if (header < 0) return [];
  return lines.slice(header + 1).flatMap((line) => {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3) return [];
    const last = cols[cols.length - 1]!;
    const current = last.endsWith("*");
    return [
      {
        id: cols[0]!,
        tailnet: cols.slice(1, -1).join(" "),
        account: current ? last.slice(0, -1) : last,
        current,
      },
    ];
  });
}

/** `tailscale ping -c 1 host` -> "pong from host (100.x) via 1.2.3.4:41641 in 23ms" */
export function parsePing(text: string, exitOk: boolean): PingResult {
  const m = text.match(/pong from .*? via (.+?) in ([\d.]+)ms/);
  if (m) return { ok: true, output: text.trim(), via: m[1]!, latencyMs: Number(m[2]) };
  return { ok: exitOk, output: text.trim(), via: "", latencyMs: null };
}

/** The tailscale CLI wording for "you need root or operator rights". */
export function isPermissionError(text: string): boolean {
  return /access denied|permission denied|must be root|--operator|use 'sudo tailscale/i.test(text);
}

/** First https URL printed by `tailscale login` / `up`. */
export function extractAuthURL(text: string): string | undefined {
  return text.match(/https:\/\/\S+/)?.[0];
}
