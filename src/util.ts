// Small formatting and desktop-integration helpers.

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "unknown";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 365) return `${d}d ago`;
  return `${Math.round(d / 365)}y ago`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

/** Copy text to the system clipboard using whatever tool the session has. */
export async function copyToClipboard(text: string): Promise<boolean> {
  const wayland = !!process.env.WAYLAND_DISPLAY;
  const candidates: string[][] = [
    ...(wayland ? [["wl-copy"]] : []),
    ["xclip", "-selection", "clipboard"],
    ["xsel", "--clipboard", "--input"],
  ];
  for (const cmd of candidates) {
    if (!Bun.which(cmd[0]!)) continue;
    try {
      const proc = Bun.spawn(cmd, { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
      proc.stdin.write(text);
      await proc.stdin.end();
      // xclip stays alive to serve the selection; only wait briefly for early failures.
      const code = await Promise.race([proc.exited, Bun.sleep(300).then(() => 0)]);
      if (code === 0) return true;
    } catch {
      // try next tool
    }
  }
  return false;
}

export function openUrl(url: string): void {
  if (!/^https?:\/\//.test(url)) return;
  if (!Bun.which("xdg-open")) return;
  Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
}

export function osLabel(os: string): string {
  const map: Record<string, string> = {
    linux: "Linux",
    windows: "Windows",
    macOS: "macOS",
    darwin: "macOS",
    iOS: "iOS",
    android: "Android",
    freebsd: "FreeBSD",
    tvOS: "tvOS",
  };
  return map[os] ?? (os || "?");
}
