// Normalised model shared by the UI and every backend implementation.
// The UI never sees raw tailscaled JSON: parse.ts converts it into these types.

export type BackendState =
  | "NoState"
  | "NeedsLogin"
  | "NeedsMachineAuth"
  | "Stopped"
  | "Starting"
  | "Running"
  | "InUseOtherUser"
  | "Unknown";

export interface UserInfo {
  id: number;
  loginName: string;
  displayName: string;
}

export interface NodeInfo {
  id: string;
  publicKey: string;
  hostName: string;
  /** MagicDNS name without the trailing dot, e.g. "host.example.ts.net". */
  dnsName: string;
  /** First label of dnsName, what `tailscale status` shows. */
  shortName: string;
  os: string;
  ips: string[];
  online: boolean;
  /** Traffic flowed recently. */
  active: boolean;
  /** "direct" when CurAddr is set, "relay" when only DERP is used, "idle" otherwise. */
  connection: "direct" | "relay" | "idle";
  /** DERP region code (e.g. "fra"), empty when unknown. */
  relay: string;
  curAddr: string;
  exitNode: boolean;
  exitNodeOption: boolean;
  /** ISO date, or null when tailscaled reports the zero time (= currently online / never). */
  lastSeen: string | null;
  rxBytes: number;
  txBytes: number;
  user: UserInfo | null;
  /** Peer advertises subnet routes besides its own addresses. */
  subnetRoutes: string[];
  expired: boolean;
  keyExpiry: string | null;
  tags: string[];
}

export interface Prefs {
  controlURL: string;
  wantRunning: boolean;
  routeAll: boolean; // accept-routes
  corpDNS: boolean; // accept-dns
  shieldsUp: boolean;
  runSSH: boolean;
  exitNodeID: string;
  exitNodeIP: string;
  exitNodeAllowLANAccess: boolean;
  hostname: string;
  advertiseRoutes: string[];
}

export interface Snapshot {
  version: string;
  backendState: BackendState;
  authURL: string;
  self: NodeInfo | null;
  peers: NodeInfo[];
  tailnetName: string;
  magicDNSSuffix: string;
  magicDNSEnabled: boolean;
  health: string[];
  /** Null when prefs could not be read (e.g. CLI fallback without LocalAPI). */
  prefs: Prefs | null;
  /** Where the data came from, for the status bar. */
  source: "localapi" | "cli" | "fake";
  fetchedAt: number;
}

export interface Account {
  id: string;
  tailnet: string;
  account: string;
  current: boolean;
}

export type SettingKey = "acceptRoutes" | "acceptDNS" | "shieldsUp" | "ssh";

/** A mutation the UI can request. Converted to CLI args by commands.ts. */
export type Action =
  | { kind: "up" }
  | { kind: "down" }
  | { kind: "login" }
  | { kind: "logout" }
  | { kind: "setExitNode"; node: string | null; allowLAN: boolean }
  | { kind: "setToggle"; key: SettingKey; value: boolean }
  | { kind: "switchAccount"; id: string }
  | { kind: "sendFile"; path: string; target: string };

export interface ActionResult {
  ok: boolean;
  output: string;
  /** Set when the failure is the classic "needs operator" permission error. */
  permissionDenied: boolean;
  /** URL to visit, when the action printed one (login). */
  authURL?: string;
}

export interface PingResult {
  ok: boolean;
  output: string;
  latencyMs: number | null;
  via: string;
}

export interface NetcheckReport {
  udp: boolean;
  ipv4: boolean;
  ipv6: boolean;
  mappingVariesByDestIP: boolean;
  upnp: boolean;
  pmp: boolean;
  pcp: boolean;
  preferredDERP: number;
  /** Sorted fastest first. */
  regions: { id: string; latencyMs: number }[];
  globalV4: string;
}

/** Everything the UI needs from tailscale. Implemented by RealBackend and FakeBackend. */
export interface Backend {
  readonly name: string;
  status(): Promise<Snapshot>;
  /** Subscribe to change notifications; returns an unsubscribe function. */
  watch(onChange: () => void): () => void;
  run(action: Action): Promise<ActionResult>;
  accounts(): Promise<{ accounts: Account[]; error?: string; permissionDenied?: boolean }>;
  ping(target: string): Promise<PingResult>;
  netcheck(): Promise<NetcheckReport>;
  serveStatus(): Promise<string>;
}
