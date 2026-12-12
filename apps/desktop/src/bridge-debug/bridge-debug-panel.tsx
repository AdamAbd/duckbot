import { useEffect, useState } from "react";
import { usePlatform } from "@duckbot/data";
import type { BridgeSession, BridgeSessionUpdate, BridgeStatus } from "@duckbot/data";

/**
 * TEMPORARY Desktop-only debug panel for the Bridge daemon (M3). Built only when
 * `VITE_DUCKBOT_BRIDGE_DEBUG=1`. It drives Pairing, folders and sessions until the shared
 * Settings `Computers` screens exist. Do not build on it.
 */

type LogLine = { runId: string; name: string; text: string };

const str = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

function describe(update: BridgeSessionUpdate): LogLine | null {
  const e = update.event;
  if (!e) return null;
  const p = e.payload;
  const runId = str(p.runId);
  if (e.name === "session.permission") return { runId, name: "permission", text: `${str(p.tool)}: ${str(p.summary)}` };
  if (e.name === "session.done") return { runId, name: "done", text: `${str(p.status)} ${str(p.branch)}` };
  return { runId, name: str(p.type) || e.name, text: str(p.text) };
}

const box = { border: "1px solid #E5E5E5", borderRadius: 8, padding: 12, marginBottom: 12 } as const;
const button = {
  fontSize: 14,
  padding: "6px 12px",
  marginRight: 8,
  borderRadius: 6,
  border: "1px solid #D4D4D4",
  background: "#FFF",
} as const;

export function BridgeDebugPanel() {
  const platform = usePlatform();
  const bridge = platform.bridge;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [sessions, setSessions] = useState<BridgeSession[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge) return;
    void bridge.status().then(setStatus);
    void bridge.listSessions().then(setSessions);
    const offStatus = bridge.onStatus(setStatus);
    const offSession = bridge.onSession((update) => {
      setSessions(update.sessions);
      const line = describe(update);
      if (line) setLog((prev) => [...prev.slice(-199), line]);
    });
    return () => {
      void offStatus.then((f) => f());
      void offSession.then((f) => f());
    };
  }, [bridge]);

  if (!bridge) return null;

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      setStatus(await bridge!.status());
    } catch (e) {
      setError(String(e));
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        aria-label="Bridge debug"
        onClick={() => setOpen(true)}
        style={{ ...button, position: "fixed", right: 16, bottom: 16, zIndex: 1000 }}
      >
        Bridge
      </button>
    );
  }

  const connection = status?.connection.state ?? "…";
  return (
    <div
      role="dialog"
      aria-label="Bridge debug panel"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        width: 420,
        maxHeight: "85vh",
        overflow: "auto",
        background: "#FFF",
        border: "1px solid #D4D4D4",
        borderRadius: 12,
        padding: 16,
        zIndex: 1000,
        fontSize: 14,
        color: "#171717",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <strong>Bridge (debug)</strong>
        <button type="button" style={button} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>

      <section style={box} aria-label="Pairing">
        <div>
          {status?.deviceName} · <span aria-label="Connection">{connection}</span>
        </div>
        <div style={{ fontSize: 12, color: "#737373" }}>{status?.apiOrigin}</div>
        {status?.pairing ? (
          <div style={{ margin: "8px 0" }}>
            Pairing code: <strong aria-label="Pairing code">{status.pairing.code}</strong>
          </div>
        ) : null}
        {status?.pairingError ? <div style={{ color: "#B91C1C" }}>{status.pairingError}</div> : null}
        <div style={{ marginTop: 8 }}>
          {!status?.paired && !status?.pairing ? (
            <>
              <button type="button" style={button} onClick={() => void run(() => bridge.pairStart("auto"))}>
                Pair
              </button>
              <button type="button" style={button} onClick={() => void run(() => bridge.pairStart("code"))}>
                Pair with code
              </button>
            </>
          ) : null}
          {status?.pairing ? (
            <button type="button" style={button} onClick={() => void run(() => bridge.pairCancel())}>
              Cancel
            </button>
          ) : null}
          {status?.paired ? (
            <button type="button" style={button} onClick={() => void run(() => bridge.unpair())}>
              Unpair
            </button>
          ) : null}
        </div>
      </section>

      <section style={box} aria-label="Folders">
        <div style={{ marginBottom: 8 }}>Folders</div>
        {status && status.folders.length === 0 ? <div style={{ color: "#737373" }}>No access</div> : null}
        {status?.folders.map((f) => (
          <div key={f.id} style={{ display: "flex", justifyContent: "space-between", margin: "4px 0" }}>
            <span title={f.path}>{f.name}</span>
            <button type="button" style={button} onClick={() => void run(() => bridge.removeFolder(f.id))}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" style={{ ...button, marginTop: 8 }} onClick={() => void run(() => bridge.addFolder())}>
          Add folder
        </button>
      </section>

      <section style={box} aria-label="Runs">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
          <span>Runs: {sessions.length}</span>
          <button type="button" style={button} onClick={() => void run(() => bridge.stopAll())}>
            Stop all
          </button>
        </div>
        {sessions.map((s) => (
          <div key={s.runId} style={{ fontSize: 12 }}>
            {s.runId} · {s.agent} · {s.state} · {s.branch}
          </div>
        ))}
        <div aria-label="Run output" style={{ fontFamily: "monospace", fontSize: 12, marginTop: 8 }}>
          {log.map((l, i) => (
            <div key={i}>
              [{l.name}] {l.text}
            </div>
          ))}
        </div>
      </section>
      {error ? <div style={{ color: "#B91C1C" }}>{error}</div> : null}
    </div>
  );
}
