// State hook: owns the latest snapshot, refresh loop and action runner.
import { useCallback, useEffect, useRef, useState } from "react";
import { describeAction } from "../backend/commands";
import type { Action, Backend, Snapshot } from "../backend/types";

export interface Notice {
  kind: "info" | "error" | "success";
  text: string;
  id: number;
}

export interface TailscaleState {
  snap: Snapshot | null;
  error: string | null;
  busy: string | null;
  notice: Notice | null;
  permissionDenied: boolean;
  authURL: string | null;
  refresh: () => Promise<void>;
  run: (action: Action, successText?: string) => Promise<boolean>;
  notify: (kind: Notice["kind"], text: string) => void;
  dismissPermission: () => void;
  /** One ping, formatted for display. */
  ping: (target: string) => Promise<string>;
}

export function useTailscale(backend: Backend, pollMs = 5000): TailscaleState {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [authURL, setAuthURL] = useState<string | null>(null);
  const seq = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    const mySeq = ++seq.current;
    try {
      const s = await backend.status();
      if (mySeq !== seq.current) return; // a newer refresh already landed
      setSnap(s);
      setError(null);
    } catch (e) {
      if (mySeq !== seq.current) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [backend]);

  const notify = useCallback((kind: Notice["kind"], text: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ kind, text, id: Date.now() });
    noticeTimer.current = setTimeout(() => setNotice(null), kind === "error" ? 8000 : 3500);
  }, []);

  const run = useCallback(
    async (action: Action, successText?: string) => {
      const label = describeAction(action);
      setBusy(label);
      try {
        const r = await backend.run(action);
        if (r.authURL) setAuthURL(r.authURL);
        if (r.ok) {
          notify("success", successText ?? `Done: ${label}`);
        } else {
          if (r.permissionDenied) setPermissionDenied(true);
          notify("error", r.output.split("\n")[0] || `Failed: ${label}`);
        }
        await refresh();
        return r.ok;
      } catch (e) {
        notify("error", e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [backend, notify, refresh],
  );

  useEffect(() => {
    void refresh();
    const unwatch = backend.watch(() => void refresh());
    const iv = setInterval(() => void refresh(), pollMs);
    return () => {
      unwatch();
      clearInterval(iv);
    };
  }, [backend, refresh, pollMs]);

  return {
    snap,
    error,
    busy,
    notice,
    permissionDenied,
    authURL: authURL ?? (snap?.authURL || null),
    refresh,
    run,
    notify,
    dismissPermission: () => setPermissionDenied(false),
    ping: async (target) => {
      try {
        const r = await backend.ping(target);
        return r.latencyMs != null ? `${r.latencyMs} ms via ${r.via}` : r.output.split("\n").pop() || "no reply";
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    },
  };
}
