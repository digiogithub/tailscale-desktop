// UI tests: real GPUI layout/hit-testing in the offscreen test renderer, fake backend.
import { afterEach, describe, expect, test } from "bun:test";
import { createTestRoot, hasNativeTestRenderer, type TestRoot } from "@gpuix/react/testing";
import { FakeBackend } from "../src/backend/fake";
import { App } from "../src/ui/App";

let current: TestRoot | null = null;
afterEach(() => {
  current?.unmount();
  current = null;
});

async function settle(t: TestRoot, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await Bun.sleep(5);
    t.renderer.dispatchNativeEvents();
    t.renderer.flush();
  }
}

function text(t: TestRoot): string {
  return t.renderer.getAllText().join("\n");
}

function click(t: TestRoot, testId: string) {
  const el = t.renderer.findByTestId(testId);
  if (!el) throw new Error(`no element ${testId}`);
  const b = t.renderer.getElementBounds(el.id);
  if (!b) throw new Error(`no bounds for ${testId}`);
  t.renderer.nativeSimulateClick(b.x + b.width / 2, b.y + b.height / 2);
}

async function mount(backend: FakeBackend) {
  const t = createTestRoot({ width: 1040, height: 740 });
  current = t;
  t.render(<App backend={backend} />);
  await settle(t);
  return t;
}

describe.if(hasNativeTestRenderer)("App (fake backend)", () => {
  test("shows self, peers and state", async () => {
    const t = await mount(new FakeBackend());
    const all = text(t);
    expect(all).toContain("Connected");
    expect(all).toContain("workstation");
    expect(all).toContain("atlas");
    expect(all).toContain("juniper");
    expect(all).toContain("100.64.1.1");
  });

  test("search filters the device list", async () => {
    const t = await mount(new FakeBackend());
    const input = t.renderer.findByTestId("search")!;
    t.renderer.nativeSimulateKeystrokes(input.id, "c e d");
    await settle(t);
    const all = text(t);
    expect(all).toContain("cedar");
    expect(all).not.toContain("juniper");
  });

  test("disconnect needs a confirming second click", async () => {
    const fb = new FakeBackend();
    const t = await mount(fb);
    click(t, "disconnect");
    await settle(t);
    expect(fb.log).toEqual([]);
    expect(text(t)).toContain("Click again to disconnect");
    click(t, "disconnect");
    await settle(t, 10);
    expect(fb.log).toEqual([["down"]]);
    expect(text(t)).toContain("Disconnected");
  });

  test("permission error shows the operator fix", async () => {
    const fb = new FakeBackend({ denyMutations: true });
    const t = await mount(fb);
    click(t, "nav-settings");
    await settle(t);
    click(t, "toggle-accept-routes");
    await settle(t, 10);
    expect(fb.log).toEqual([["set", "--accept-routes=true"]]);
    const all = text(t);
    expect(all).toContain("Permission denied");
    expect(all).toContain("sudo tailscale set --operator=$USER");
  });
});
