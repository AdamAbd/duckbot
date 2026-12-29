import { usePlatform, type BridgeSession, type BridgeStatus, type DesktopBridge } from "@duckbot/data";
import type { CodingAgent } from "@duckbot/domain";
import type { AppLogoName } from "@duckbot/ui";
import { useEffect, useState } from "react";

/** Coding Agent display names and logos (Figma `icon/brand-*`). */
export const AGENT_NAMES: Record<CodingAgent, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  agy: "Antigravity",
  opencode: "OpenCode",
};
export const AGENT_LOGOS: Record<CodingAgent, AppLogoName> = {
  "claude-code": "claude-code",
  codex: "codex",
  agy: "antigravity",
  opencode: "opencode",
};
export const AGENT_ORDER: CodingAgent[] = ["claude-code", "codex", "agy", "opencode"];

/**
 * The Desktop daemon seam, only in the Desktop app (`platform.kind === "desktop"` and
 * `platform.bridge`). On web and mobile this returns `null` and screens read `GET /api/desktops`.
 * On mount: `status()`, then live `onStatus`.
 */
export function useBridge(): { bridge: DesktopBridge; status: BridgeStatus | null } | null {
  const platform = usePlatform();
  const bridge = platform.kind === "desktop" ? (platform.bridge ?? null) : null;
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    let off: (() => void) | null = null;
    void bridge.status().then(
      (s) => alive && setStatus(s),
      () => undefined,
    );
    void bridge.onStatus((s) => alive && setStatus(s)).then((u) => (alive ? (off = u) : u()));
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge]);
  return bridge ? { bridge, status } : null;
}

/** Active Runs on this Desktop (`onSession`), Desktop app only. */
export function useBridgeSessions(bridge: DesktopBridge | null): BridgeSession[] {
  const [sessions, setSessions] = useState<BridgeSession[]>([]);
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    let off: (() => void) | null = null;
    void bridge.listSessions().then(
      (s) => alive && setSessions(s),
      () => undefined,
    );
    void bridge.onSession((u) => alive && setSessions(u.sessions)).then((un) => (alive ? (off = un) : un()));
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge]);
  return sessions;
}

/** `Pair again` states: the device key is gone or no longer accepted. */
export function needsPairAgain(status: BridgeStatus | null): boolean {
  return status?.connection.state === "revoked" || status?.connection.state === "pair_again";
}

/** Short duration for Run rows: `42s`, `1m 4s`, `1h 2m`. */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** The error of a Sandbox folder that `SandboxFolder` refuses. */
export const FOLDER_ERROR = "Use a relative folder such as projects/app. The runs directory is reserved.";

/** `/Users/sam/Code/duckbot` -> `~/Code/duckbot` for display only. */
export function displayPath(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+/, "~");
}
