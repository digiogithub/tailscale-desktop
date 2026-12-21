// Pure mapping from UI actions to `tailscale` CLI argument vectors.
// Toggles use `tailscale set`, which changes one pref without re-stating every
// non-default flag (as `tailscale up` would require).
import type { Action, SettingKey } from "./types";

export const SETTING_FLAGS: Record<SettingKey, string> = {
  acceptRoutes: "--accept-routes",
  acceptDNS: "--accept-dns",
  shieldsUp: "--shields-up",
  ssh: "--ssh",
};

export function buildArgs(action: Action): string[] {
  switch (action.kind) {
    case "up":
      return ["up"];
    case "down":
      return ["down"];
    case "login":
      return ["login"];
    case "logout":
      return ["logout"];
    case "setExitNode":
      return [
        "set",
        `--exit-node=${action.node ?? ""}`,
        // LAN access only makes sense with an exit node; always reset it when clearing.
        `--exit-node-allow-lan-access=${action.node ? action.allowLAN : false}`,
      ];
    case "setToggle":
      return ["set", `${SETTING_FLAGS[action.key]}=${action.value}`];
    case "switchAccount":
      if (!/^[\w.@-]+$/.test(action.id)) throw new Error(`invalid account id: ${action.id}`);
      return ["switch", action.id];
    case "sendFile":
      if (!action.target || /[\s:]/.test(action.target)) throw new Error(`invalid target: ${action.target}`);
      return ["file", "cp", action.path, `${action.target}:`];
  }
}

/** Human-readable command for confirmations and logs. */
export function describeAction(action: Action): string {
  return ["tailscale", ...buildArgs(action)].join(" ");
}

export const OPERATOR_FIX = "sudo tailscale set --operator=$USER";
