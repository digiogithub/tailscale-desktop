import { useEffect, useMemo, useState } from "react";
import { OPERATOR_FIX } from "../backend/commands";
import { filterPeers } from "../backend/parse";
import type { Account, Backend, BackendState, NetcheckReport, NodeInfo, Snapshot } from "../backend/types";
import { copyToClipboard, formatBytes, openUrl, osLabel, timeAgo } from "../util";
import { Btn, C, Card, Col, ConfirmBtn, Copyable, Dot, MONO, Pill, Row, SectionTitle, T, Toggle } from "./kit";
import { useTailscale, type TailscaleState } from "./useTailscale";

type View = "peers" | "exit" | "settings" | "accounts" | "diagnostics";

const VIEWS: { id: View; label: string }[] = [
  { id: "peers", label: "Devices" },
  { id: "exit", label: "Exit node" },
  { id: "settings", label: "Settings" },
  { id: "accounts", label: "Accounts" },
  { id: "diagnostics", label: "Diagnostics" },
];

function initialView(): View {
  const v = process.env.TS_VIEW as View | undefined;
  return v && VIEWS.some((x) => x.id === v) ? v : "peers";
}

export function stateColor(s: BackendState): string {
  if (s === "Running") return C.green;
  if (s === "Starting") return C.yellow;
  if (s === "NeedsLogin" || s === "NeedsMachineAuth") return C.yellow;
  if (s === "Stopped") return C.faint;
  return C.red;
}

export function App(props: { backend: Backend; onSnapshot?: (s: Snapshot) => void }) {
  const ts = useTailscale(props.backend);
  const [view, setView] = useState<View>(initialView());
  const copy = async (v: string) => {
    const ok = await copyToClipboard(v);
    ts.notify(ok ? "success" : "error", ok ? `Copied ${v}` : "No clipboard tool found (install wl-clipboard or xclip)");
  };

  useEffect(() => {
    if (ts.snap) props.onSnapshot?.(ts.snap);
  }, [ts.snap, props.onSnapshot]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: C.bg,
      }}
    >
      <Header ts={ts} />
      <Banners ts={ts} copy={copy} />
      <div style={{ display: "flex", flexDirection: "row", flexGrow: 1, minHeight: 0 }}>
        <Sidebar view={view} setView={setView} snap={ts.snap} />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            minHeight: 0,
            padding: 20,
            gap: 16,
            overflowY: "scroll",
            scrollbarColor: "#3b4552",
          }}
        >
          {!ts.snap ? (
            <Card>
              <T color={ts.error ? C.red : C.muted}>{ts.error ? `Cannot reach tailscaled: ${ts.error}` : "Loading…"}</T>
            </Card>
          ) : view === "peers" ? (
            <PeersView snap={ts.snap} ts={ts} copy={copy} />
          ) : view === "exit" ? (
            <ExitNodeView snap={ts.snap} ts={ts} />
          ) : view === "settings" ? (
            <SettingsView snap={ts.snap} ts={ts} />
          ) : view === "accounts" ? (
            <AccountsView backend={props.backend} ts={ts} />
          ) : (
            <DiagnosticsView backend={props.backend} snap={ts.snap} />
          )}
        </div>
      </div>
      <StatusBar ts={ts} />
    </div>
  );
}

// ------------------------------------------------------------------ header

function Header({ ts }: { ts: TailscaleState }) {
  const s = ts.snap;
  const state = s?.backendState ?? "Unknown";
  const running = state === "Running";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingLeft: 20,
        paddingRight: 20,
        paddingTop: 14,
        paddingBottom: 14,
        backgroundColor: C.panel,
        borderBottomWidth: 1,
        borderColor: C.border,
      }}
    >
      <Logo />
      <Col gap={2} style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
        <T size={16} weight={700}>
          Tailscale
        </T>
        <T size={12} color={C.muted}>
          {s ? `${s.tailnetName || "no tailnet"}${s.self ? ` · ${s.self.shortName}` : ""}` : "connecting to tailscaled…"}
        </T>
      </Col>
      <Row gap={6}>
        <Dot color={stateColor(state)} size={10} />
        <T weight={600} color={stateColor(state)}>
          {state === "Running" ? "Connected" : state === "Stopped" ? "Disconnected" : state}
        </T>
      </Row>
      {ts.busy ? <Pill label="working…" color={C.yellow} /> : null}
      {s?.backendState === "NeedsLogin" ? (
        <Btn label="Log in" variant="primary" disabled={!!ts.busy} onClick={() => void ts.run({ kind: "login" }, "Login started")} />
      ) : running ? (
        <ConfirmBtn
          testId="disconnect"
          label="Disconnect"
          confirmLabel="Click again to disconnect"
          disabled={!!ts.busy}
          onConfirm={() => void ts.run({ kind: "down" }, "Disconnected")}
        />
      ) : (
        <Btn
          testId="connect"
          label="Connect"
          variant="primary"
          disabled={!!ts.busy || !s}
          onClick={() => void ts.run({ kind: "up" }, "Connected")}
        />
      )}
      <Btn label="Refresh" variant="ghost" onClick={() => void ts.refresh()} />
    </div>
  );
}

function Logo() {
  // 3x3 dot grid, a nod to the Tailscale mark.
  const on = [1, 3, 4, 5, 7];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      {[0, 1, 2].map((r) => (
        <div key={r} style={{ display: "flex", flexDirection: "row", gap: 3 }}>
          {[0, 1, 2].map((c) => (
            <div
              key={c}
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: on.includes(r * 3 + c) ? C.text : "#3b4552",
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ banners

function Banner(props: { color: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingLeft: 20,
        paddingRight: 20,
        paddingTop: 10,
        paddingBottom: 10,
        backgroundColor: C.panel2,
        borderBottomWidth: 1,
        borderLeftWidth: 4,
        borderColor: props.color,
      }}
    >
      {props.children}
    </div>
  );
}

function Banners({ ts, copy }: { ts: TailscaleState; copy: (v: string) => void }) {
  const s = ts.snap;
  return (
    <>
      {ts.permissionDenied ? (
        <Banner color={C.red}>
          <Col gap={4} style={{ flexGrow: 1, flexShrink: 1 }}>
            <T weight={700} color={C.red}>
              Permission denied
            </T>
            <T size={12} color={C.muted}>
              tailscaled only accepts changes from root or the configured operator. Run once in a terminal:
            </T>
            <Row>
              <Copyable value={OPERATOR_FIX} onCopy={copy} color={C.yellow} size={13} />
              <T size={11} color={C.faint}>
                (click to copy)
              </T>
            </Row>
          </Col>
          <Btn label="Dismiss" small variant="ghost" onClick={ts.dismissPermission} />
        </Banner>
      ) : null}
      {ts.authURL ? (
        <Banner color={C.yellow}>
          <Col gap={4} style={{ flexGrow: 1, flexShrink: 1 }}>
            <T weight={700} color={C.yellow}>
              Login required
            </T>
            <Copyable value={ts.authURL} onCopy={copy} />
          </Col>
          <Btn label="Open in browser" small variant="primary" onClick={() => openUrl(ts.authURL!)} />
        </Banner>
      ) : null}
      {s && s.health.length > 0 ? (
        <Banner color={C.yellow}>
          <Col gap={2} style={{ flexGrow: 1, flexShrink: 1 }}>
            {s.health.map((h, i) => (
              <T key={i} size={12} color={C.muted}>
                {`Health: ${h}`}
              </T>
            ))}
          </Col>
        </Banner>
      ) : null}
      {ts.notice ? (
        <Banner color={ts.notice.kind === "error" ? C.red : ts.notice.kind === "success" ? C.green : C.accent}>
          <T size={12} color={ts.notice.kind === "error" ? C.red : C.text}>
            {ts.notice.text}
          </T>
        </Banner>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ sidebar

function Sidebar(props: { view: View; setView: (v: View) => void; snap: Snapshot | null }) {
  const online = props.snap?.peers.filter((p) => p.online).length ?? 0;
  const exit = props.snap?.peers.find((p) => p.exitNode);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 190,
        flexShrink: 0,
        padding: 12,
        gap: 4,
        backgroundColor: C.panel,
        borderRightWidth: 1,
        borderColor: C.border,
      }}
    >
      {VIEWS.map((v) => {
        const sel = v.id === props.view;
        const badge = v.id === "peers" && props.snap ? `${online}/${props.snap.peers.length}` : v.id === "exit" && exit ? "on" : "";
        return (
          <div
            key={v.id}
            testId={`nav-${v.id}`}
            role="tab"
            aria-selected={sel}
            onClick={() => props.setView(v.id)}
            style={{
              display: "flex",
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              paddingLeft: 12,
              paddingRight: 12,
              paddingTop: 8,
              paddingBottom: 8,
              borderRadius: 6,
              cursor: "pointer",
              backgroundColor: sel ? "#1f2a38" : "transparent",
              hover: { backgroundColor: sel ? "#1f2a38" : C.panel2 },
            }}
          >
            <T weight={sel ? 700 : 500} color={sel ? C.text : C.muted}>
              {v.label}
            </T>
            {badge ? (
              <T size={11} color={v.id === "exit" ? C.purple : C.faint}>
                {badge}
              </T>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ peers

function SelfCard({ snap, copy }: { snap: Snapshot; copy: (v: string) => void }) {
  const me = snap.self;
  if (!me) return null;
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Col gap={2}>
          <T size={12} weight={700} color={C.muted}>
            THIS DEVICE
          </T>
          <T size={18} weight={700}>
            {me.shortName}
          </T>
        </Col>
        <Col gap={2} style={{ alignItems: "flex-end" }}>
          <T size={12} color={C.muted} style={{ whiteSpace: "nowrap" }}>
            {me.user ? `${me.user.displayName} · ${me.user.loginName}` : ""}
          </T>
          <T size={12} color={C.faint} style={{ whiteSpace: "nowrap" }}>
            {osLabel(me.os)} · tailscale {snap.version.split("-")[0]}
          </T>
        </Col>
      </Row>
      <Row gap={4} style={{ flexWrap: "wrap" }}>
        {me.ips.map((ip) => (
          <Copyable key={ip} value={ip} onCopy={copy} size={13} color={C.cyan} />
        ))}
        {me.dnsName ? <Copyable value={me.dnsName} onCopy={copy} size={13} color={C.muted} /> : null}
      </Row>
      <Row gap={6}>
        {snap.magicDNSEnabled ? <Pill label={`MagicDNS · ${snap.magicDNSSuffix}`} color={C.green} /> : <Pill label="MagicDNS off" color={C.faint} />}
        {snap.prefs?.exitNodeID ? <Pill label="using exit node" color={C.purple} /> : null}
        {snap.prefs?.shieldsUp ? <Pill label="shields up" color={C.yellow} /> : null}
        {snap.prefs?.runSSH ? <Pill label="Tailscale SSH" color={C.cyan} /> : null}
      </Row>
    </Card>
  );
}

type PeerFilter = "all" | "online" | "exit";

function PeersView({ snap, ts, copy }: { snap: Snapshot; ts: TailscaleState; copy: (v: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PeerFilter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const peers = useMemo(
    () => filterPeers(snap.peers, query, { onlineOnly: filter === "online", exitOnly: filter === "exit" }),
    [snap.peers, query, filter],
  );
  return (
    <>
      <SelfCard snap={snap} copy={copy} />
      <Row gap={10}>
        <div
          style={{
            flexGrow: 1,
            flexShrink: 1,
            paddingLeft: 10,
            paddingRight: 10,
            paddingTop: 7,
            paddingBottom: 7,
            borderRadius: 6,
            backgroundColor: C.panel,
            borderWidth: 1,
            borderColor: C.border,
          }}
        >
          <input
            testId="search"
            value={query}
            placeholder="Search devices by name, IP, OS, owner…"
            onChange={(e) => setQuery(e.value ?? "")}
            theme={{ appearance: "dark", text: C.text, textMuted: C.faint, caret: C.accent, accent: C.accent, bg: C.panel }}
            style={{ color: C.text, fontSize: 13, width: "100%" }}
          />
        </div>
        {(["all", "online", "exit"] as const).map((f) => (
          <Btn
            key={f}
            small
            label={f === "all" ? "All" : f === "online" ? "Online" : "Exit nodes"}
            variant={filter === f ? "primary" : "default"}
            onClick={() => setFilter(f)}
          />
        ))}
      </Row>
      <SectionTitle>{`DEVICES · ${peers.length} shown · ${snap.peers.filter((p) => p.online).length} online`}</SectionTitle>
      <Col gap={0} style={{ backgroundColor: C.panel, borderRadius: 10, borderWidth: 1, borderColor: C.border }}>
        {peers.length === 0 ? (
          <div style={{ padding: 16 }}>
            <T color={C.muted}>No devices match.</T>
          </div>
        ) : (
          peers.map((p, i) => (
            <PeerRow
              key={p.publicKey || p.id}
              peer={p}
              first={i === 0}
              open={open === p.id}
              toggle={() => setOpen(open === p.id ? null : p.id)}
              ts={ts}
              copy={copy}
              allowLAN={snap.prefs?.exitNodeAllowLANAccess ?? false}
            />
          ))
        )}
      </Col>
    </>
  );
}

function connLabel(p: NodeInfo): { label: string; color: string } {
  if (!p.online) return { label: "offline", color: C.faint };
  if (p.connection === "direct") return { label: "direct", color: C.green };
  if (p.connection === "relay") return { label: `relay ${p.relay}`, color: C.yellow };
  return { label: "idle", color: C.muted };
}

function PeerRow(props: {
  peer: NodeInfo;
  first: boolean;
  open: boolean;
  toggle: () => void;
  ts: TailscaleState;
  copy: (v: string) => void;
  allowLAN: boolean;
}) {
  const p = props.peer;
  const conn = connLabel(p);
  const [ping, setPing] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", flexDirection: "column", borderTopWidth: props.first ? 0 : 1, borderColor: C.border }}>
      <div
        onClick={props.toggle}
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingLeft: 14,
          paddingRight: 14,
          paddingTop: 10,
          paddingBottom: 10,
          cursor: "pointer",
          hover: { backgroundColor: C.panel2 },
        }}
      >
        <Dot color={p.online ? C.green : "#4a5563"} />
        <Col gap={1} style={{ width: 220, flexShrink: 0 }}>
          <T weight={600} color={p.online ? C.text : C.muted} style={{ whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
            {p.shortName}
          </T>
          <T size={11} color={C.faint} style={{ whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
            {`${osLabel(p.os)}${p.user ? ` · ${p.user.loginName}` : ""}`}
          </T>
        </Col>
        <div style={{ width: 130, flexShrink: 0 }}>
          <T mono size={12} color={p.online ? C.cyan : C.faint}>
            {p.ips[0] ?? ""}
          </T>
        </div>
        <Row gap={6} style={{ flexGrow: 1, flexShrink: 1 }}>
          {p.exitNode ? <Pill label="EXIT NODE" color="#ffffff" bg="#5b3c99" /> : p.exitNodeOption ? <Pill label="exit" color={C.purple} /> : null}
          {p.subnetRoutes.length ? <Pill label="subnets" color={C.cyan} /> : null}
          {p.expired ? <Pill label="key expired" color={C.red} /> : null}
        </Row>
        <div style={{ width: 90, flexShrink: 0, display: "flex", flexDirection: "row", justifyContent: "flex-end" }}>
          <T size={12} color={conn.color}>
            {p.online ? conn.label : timeAgo(p.lastSeen)}
          </T>
        </div>
      </div>
      {props.open ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            paddingLeft: 34,
            paddingRight: 14,
            paddingBottom: 12,
          }}
        >
          <Row gap={4} style={{ flexWrap: "wrap" }}>
            {[...p.ips, p.dnsName].filter(Boolean).map((v) => (
              <Copyable key={v} value={v} onCopy={props.copy} color={C.cyan} />
            ))}
          </Row>
          <Detail k="Connection" v={p.curAddr ? `direct via ${p.curAddr}` : p.relay ? `DERP ${p.relay}` : "—"} />
          <Detail k="Last seen" v={p.online ? "online now" : timeAgo(p.lastSeen)} />
          <Detail k="Traffic" v={`↓ ${formatBytes(p.rxBytes)}  ↑ ${formatBytes(p.txBytes)}`} />
          {p.subnetRoutes.length ? <Detail k="Routes" v={p.subnetRoutes.join(", ")} /> : null}
          {p.tags.length ? <Detail k="Tags" v={p.tags.join(", ")} /> : null}
          {p.keyExpiry ? <Detail k="Key expiry" v={p.keyExpiry.slice(0, 10)} /> : null}
          <Row gap={8}>
            <Btn
              small
              label="Ping"
              disabled={!p.online}
              onClick={async () => {
                setPing("pinging…");
                setPing(await props.ts.ping(p.ips[0] ?? p.dnsName));
              }}
            />
            {p.exitNodeOption ? (
              p.exitNode ? (
                <Btn
                  small
                  label="Stop using as exit node"
                  disabled={!!props.ts.busy}
                  onClick={() => void props.ts.run({ kind: "setExitNode", node: null, allowLAN: false }, "Exit node cleared")}
                />
              ) : (
                <Btn
                  small
                  label="Use as exit node"
                  disabled={!!props.ts.busy || !p.online}
                  onClick={() =>
                    void props.ts.run(
                      { kind: "setExitNode", node: p.ips[0] ?? p.dnsName, allowLAN: props.allowLAN },
                      `Exit node: ${p.shortName}`,
                    )
                  }
                />
              )
            ) : null}
            {ping ? (
              <T size={12} color={C.muted} mono>
                {ping}
              </T>
            ) : null}
          </Row>
        </div>
      ) : null}
    </div>
  );
}

function Detail({ k, v }: { k: string; v: string }) {
  return (
    <Row gap={12}>
      <div style={{ width: 90 }}>
        <T size={12} color={C.faint}>
          {k}
        </T>
      </div>
      <T size={12} color={C.text}>
        {v}
      </T>
    </Row>
  );
}

// ------------------------------------------------------------------ exit node

function ExitNodeView({ snap, ts }: { snap: Snapshot; ts: TailscaleState }) {
  const options = snap.peers.filter((p) => p.exitNodeOption);
  const current = snap.peers.find((p) => p.exitNode) ?? null;
  const allowLAN = snap.prefs?.exitNodeAllowLANAccess ?? false;
  const busy = !!ts.busy;
  return (
    <>
      <Card>
        <SectionTitle>EXIT NODE</SectionTitle>
        <T size={14}>{current ? `Routing all internet traffic through ${current.shortName}` : "Not using an exit node"}</T>
        <Toggle
          label="Allow local network access"
          hint="Keep reaching LAN devices (printers, NAS) while using an exit node."
          value={allowLAN}
          disabled={busy || !current}
          onChange={(v) => void ts.run({ kind: "setExitNode", node: current?.ips[0] ?? null, allowLAN: v })}
        />
      </Card>
      <Col gap={0} style={{ backgroundColor: C.panel, borderRadius: 10, borderWidth: 1, borderColor: C.border }}>
        <ExitOption
          label="None"
          sub="Use your own internet connection"
          selected={!current}
          disabled={busy || !current}
          onPick={() => void ts.run({ kind: "setExitNode", node: null, allowLAN: false }, "Exit node cleared")}
        />
        {options.map((p) => (
          <ExitOption
            key={p.id}
            label={p.shortName}
            sub={`${p.ips[0] ?? ""} · ${osLabel(p.os)}${p.online ? "" : ` · offline ${timeAgo(p.lastSeen)}`}`}
            selected={p.exitNode}
            disabled={busy || !p.online || p.exitNode}
            online={p.online}
            onPick={() =>
              void ts.run({ kind: "setExitNode", node: p.ips[0] ?? p.dnsName, allowLAN }, `Exit node: ${p.shortName}`)
            }
          />
        ))}
        {options.length === 0 ? (
          <div style={{ padding: 14 }}>
            <T color={C.muted}>No device in this tailnet offers itself as an exit node.</T>
          </div>
        ) : null}
      </Col>
    </>
  );
}

function ExitOption(props: {
  label: string;
  sub: string;
  selected: boolean;
  disabled: boolean;
  online?: boolean;
  onPick: () => void;
}) {
  return (
    <div
      onClick={() => !props.disabled && props.onPick()}
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 12,
        borderBottomWidth: 1,
        borderColor: C.border,
        cursor: props.disabled ? "default" : "pointer",
        hover: props.disabled ? {} : { backgroundColor: C.panel2 },
      }}
    >
      <div
        style={{
          width: 16,
          height: 16,
          borderRadius: 8,
          borderWidth: 2,
          borderColor: props.selected ? C.purple : "#4a5563",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.selected ? <div style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.purple }} /> : null}
      </div>
      <Col gap={1}>
        <T weight={600} color={props.online === false ? C.muted : C.text}>
          {props.label}
        </T>
        <T size={11} color={C.faint}>
          {props.sub}
        </T>
      </Col>
    </div>
  );
}

// ------------------------------------------------------------------ settings

function SettingsView({ snap, ts }: { snap: Snapshot; ts: TailscaleState }) {
  const p = snap.prefs;
  if (!p) {
    return (
      <Card>
        <T color={C.muted}>Preferences are not readable from this backend.</T>
      </Card>
    );
  }
  const busy = !!ts.busy;
  return (
    <>
      <Card>
        <SectionTitle>NETWORK</SectionTitle>
        <Toggle
          testId="toggle-accept-routes"
          label="Use Tailscale subnets"
          hint="Accept subnet routes advertised by other devices (--accept-routes)."
          value={p.routeAll}
          disabled={busy}
          onChange={(v) => void ts.run({ kind: "setToggle", key: "acceptRoutes", value: v })}
        />
        <Toggle
          label="Use Tailscale DNS"
          hint="Use MagicDNS and the tailnet's DNS settings (--accept-dns)."
          value={p.corpDNS}
          disabled={busy}
          onChange={(v) => void ts.run({ kind: "setToggle", key: "acceptDNS", value: v })}
        />
        <Toggle
          label="Block incoming connections"
          hint="Shields up: other devices cannot connect to this one."
          value={p.shieldsUp}
          disabled={busy}
          onChange={(v) => void ts.run({ kind: "setToggle", key: "shieldsUp", value: v })}
        />
        <Toggle
          label="Run Tailscale SSH server"
          hint="Allow SSH into this device authorised by tailnet policy (--ssh)."
          value={p.runSSH}
          disabled={busy}
          onChange={(v) => void ts.run({ kind: "setToggle", key: "ssh", value: v })}
        />
      </Card>
      <Card>
        <SectionTitle>DAEMON</SectionTitle>
        <Detail k="Control" v={p.controlURL || "default"} />
        <Detail k="Wants run" v={p.wantRunning ? "yes" : "no"} />
        <Detail k="Advertises" v={p.advertiseRoutes.length ? p.advertiseRoutes.join(", ") : "no routes"} />
        <Detail k="Data from" v={snap.source} />
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ accounts

function AccountsView({ backend, ts }: { backend: Backend; ts: TailscaleState }) {
  const [state, setState] = useState<{ accounts: Account[]; error?: string; permissionDenied?: boolean } | null>(null);
  const load = () => void backend.accounts().then(setState);
  useEffect(load, [backend]);
  const busy = !!ts.busy;
  return (
    <>
      <Card>
        <SectionTitle right={<Btn small variant="ghost" label="Reload" onClick={load} />}>ACCOUNTS</SectionTitle>
        {!state ? (
          <T color={C.muted}>Loading…</T>
        ) : state.error ? (
          <Col gap={6}>
            <T color={C.red} size={12}>
              {state.error.split("\n")[0]}
            </T>
            {state.permissionDenied ? (
              <T size={12} color={C.muted}>
                {`Listing accounts needs operator rights: ${OPERATOR_FIX}`}
              </T>
            ) : null}
          </Col>
        ) : (
          state.accounts.map((a) => (
            <Row key={a.id} style={{ justifyContent: "space-between", padding: 6 }}>
              <Col gap={1}>
                <T weight={600}>{a.account}</T>
                <T size={11} color={C.faint}>
                  {`${a.tailnet} · ${a.id}`}
                </T>
              </Col>
              {a.current ? (
                <Pill label="current" color={C.green} />
              ) : (
                <Btn
                  small
                  label="Switch"
                  disabled={busy}
                  onClick={() => void ts.run({ kind: "switchAccount", id: a.id }, `Switched to ${a.account}`).then(load)}
                />
              )}
            </Row>
          ))
        )}
      </Card>
      <Card>
        <SectionTitle>SESSION</SectionTitle>
        <Row>
          <Btn label="Add account / log in" disabled={busy} onClick={() => void ts.run({ kind: "login" }, "Login started")} />
          <ConfirmBtn
            label="Log out"
            confirmLabel="Click again to log out"
            disabled={busy}
            onConfirm={() => void ts.run({ kind: "logout" }, "Logged out")}
          />
        </Row>
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ diagnostics

function DiagnosticsView({ backend, snap }: { backend: Backend; snap: Snapshot }) {
  const [nc, setNc] = useState<NetcheckReport | null>(null);
  const [ncState, setNcState] = useState<"idle" | "running" | string>("idle");
  const [serve, setServe] = useState<string>("…");
  useEffect(() => void backend.serveStatus().then(setServe, (e) => setServe(String(e))), [backend]);
  const runNetcheck = async () => {
    setNcState("running");
    try {
      setNc(await backend.netcheck());
      setNcState("idle");
    } catch (e) {
      setNcState(e instanceof Error ? e.message : String(e));
    }
  };
  const flag = (k: string, v: boolean) => <Pill key={k} label={`${k} ${v ? "yes" : "no"}`} color={v ? C.green : C.faint} />;
  return (
    <>
      <Card>
        <SectionTitle
          right={<Btn small label={ncState === "running" ? "Running…" : "Run netcheck"} disabled={ncState === "running"} onClick={() => void runNetcheck()} />}
        >
          NETCHECK
        </SectionTitle>
        {ncState !== "idle" && ncState !== "running" ? <T color={C.red} size={12}>{ncState}</T> : null}
        {nc ? (
          <Col gap={8}>
            <Row gap={6} style={{ flexWrap: "wrap" }}>
              {flag("UDP", nc.udp)}
              {flag("IPv4", nc.ipv4)}
              {flag("IPv6", nc.ipv6)}
              {flag("UPnP", nc.upnp)}
              {flag("NAT-PMP", nc.pmp)}
              {flag("PCP", nc.pcp)}
              {flag("Hard NAT", nc.mappingVariesByDestIP)}
            </Row>
            <Detail k="Public IPv4" v={nc.globalV4 || "—"} />
            <Detail k="Nearest DERP" v={String(nc.preferredDERP)} />
            <Col gap={3}>
              {nc.regions.slice(0, 8).map((r) => (
                <Row key={r.id} gap={10}>
                  <div style={{ width: 60 }}>
                    <T size={12} color={C.muted} mono>{`#${r.id}`}</T>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 4,
                      width: Math.max(4, Math.min(300, r.latencyMs * 1.2)),
                      backgroundColor: r.latencyMs < 50 ? C.green : r.latencyMs < 120 ? C.yellow : C.red,
                    }}
                  />
                  <T size={12} color={C.text} mono>{`${r.latencyMs.toFixed(1)} ms`}</T>
                </Row>
              ))}
            </Col>
          </Col>
        ) : ncState === "idle" ? (
          <T size={12} color={C.muted}>
            Probes UDP, NAT type and latency to every DERP relay region (takes a few seconds).
          </T>
        ) : null}
      </Card>
      <Card>
        <SectionTitle>SERVE / FUNNEL</SectionTitle>
        <T size={12} color={C.muted} style={{ fontFamily: MONO }}>
          {serve}
        </T>
      </Card>
      <Card>
        <SectionTitle>VERSION</SectionTitle>
        <T size={12} color={C.muted} mono>
          {snap.version}
        </T>
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ status bar

function StatusBar({ ts }: { ts: TailscaleState }) {
  const s = ts.snap;
  const [, tick] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  const age = s ? Math.round((Date.now() - s.fetchedAt) / 1000) : 0;
  return (
    <Row
      style={{
        justifyContent: "space-between",
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 6,
        paddingBottom: 6,
        backgroundColor: C.panel,
        borderTopWidth: 1,
        borderColor: C.border,
      }}
    >
      <T size={11} color={ts.error ? C.red : C.faint}>
        {ts.error ? `error: ${ts.error}` : s ? `source: ${s.source} · updated ${age}s ago` : "…"}
      </T>
      <T size={11} color={C.faint}>
        {ts.busy ?? (s ? `${s.peers.filter((p) => p.online).length} of ${s.peers.length} devices online` : "")}
      </T>
    </Row>
  );
}
