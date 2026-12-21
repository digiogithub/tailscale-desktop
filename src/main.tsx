// Entry point. Env:
//   TS_BACKEND=fake      use the in-memory fake backend (no tailscaled needed)
//   TS_FAKE_DENY=1       fake backend answers every mutation with a permission error
//   TAILSCALE_BIN        tailscale CLI to use for mutations (default: tailscale on PATH)
//   TAILSCALE_SOCKET     tailscaled socket (default: /var/run/tailscale/tailscaled.sock)
//   SMOKE=1              open, wait for first painted frame with data, print SMOKE_OK {...}, exit 0
const t0 = performance.now();

import { useEffect, useState } from "react";
import { render, useGpuixRequired } from "@gpuix/react";
import { FakeBackend } from "./backend/fake";
import { RealBackend } from "./backend/real";
import type { Backend, Snapshot } from "./backend/types";
import { App } from "./ui/App";

const SMOKE = process.env.SMOKE === "1";
const SMOKE_TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 15000);

const backend: Backend =
  process.env.TS_BACKEND === "fake"
    ? new FakeBackend({ denyMutations: process.env.TS_FAKE_DENY === "1" })
    : new RealBackend();

/** In smoke mode: once data is in and a frame after it has painted, report and exit. */
function SmokeProbe({ snap }: { snap: Snapshot | null }) {
  const renderer = useGpuixRequired();
  const [firstFrameMs, setFirstFrameMs] = useState<number | null>(null);
  useEffect(() => {
    const iv = setInterval(() => {
      const frames = renderer.getDebugFrameOverlayStats?.().frames ?? 0;
      if (frames >= 1 && firstFrameMs === null) setFirstFrameMs(performance.now() - t0);
    }, 1);
    return () => clearInterval(iv);
  }, [renderer, firstFrameMs]);
  useEffect(() => {
    if (!snap) return;
    const framesAtData = renderer.getDebugFrameOverlayStats?.().frames ?? 0;
    const iv = setInterval(() => {
      const frames = renderer.getDebugFrameOverlayStats?.().frames ?? 0;
      if (frames > framesAtData) {
        clearInterval(iv);
        const mem = process.memoryUsage();
        console.log(
          "SMOKE_OK " +
            JSON.stringify({
              backend: backend.name,
              source: snap.source,
              backendState: snap.backendState,
              peers: snap.peers.length,
              peersOnline: snap.peers.filter((p) => p.online).length,
              hasSelf: !!snap.self,
              msToFirstFrame: Math.round(firstFrameMs ?? performance.now() - t0),
              msToDataFrame: Math.round(performance.now() - t0),
              rssMB: +(mem.rss / 1048576).toFixed(1),
            }),
        );
        process.exit(0);
      }
    }, 1);
    return () => clearInterval(iv);
  }, [snap, renderer]);
  return null;
}

function Root() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  return (
    <>
      <App backend={backend} onSnapshot={SMOKE ? setSnap : undefined} />
      {SMOKE ? <SmokeProbe snap={snap} /> : null}
    </>
  );
}

if (SMOKE) {
  setTimeout(() => {
    console.error(`SMOKE_FAIL timeout after ${SMOKE_TIMEOUT_MS}ms`);
    process.exit(1);
  }, SMOKE_TIMEOUT_MS).unref?.();
}

render(<Root />, {
  title: "Tailscale",
  appName: "Tailscale Desktop",
  width: 1040,
  height: 740,
  minWidth: 760,
  minHeight: 520,
  ...(SMOKE ? { debugFrameOverlay: "minimal" as const } : {}),
});
