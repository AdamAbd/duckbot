import type { ScreenRequest, ScreenReply } from "@duckbot/domain";

type Scope = Pick<ScreenRequest, "surface" | "bot" | "targetId" | "mode"> & { userId: string; sessionId: string };
type Entry = Scope & { key: string; start: number; expires: number; phase: "grant" | "session" };
interface RecordEntry {
  targetId: string;
  mode: "view";
  start: number;
  end: number;
  reason: "expired" | "disconnect" | "lost";
}
export interface ScreenState {
  active: Entry[];
  records: RecordEntry[];
}
const LEASE_MS = 4000;
const SESSION_MS = 15 * 60_000;

function record(state: ScreenState, entry: Entry, end: number, reason: RecordEntry["reason"]) {
  const { targetId, mode, start } = entry;
  state.records.push({ targetId, mode, start, end, reason });
  if (state.records.length > 100) state.records.shift();
}

/** A test frame. Only the clock changes. Never interpolate data from a Computer or a User. */
function picture(now: number) {
  const clock = new Date(now).toISOString().slice(11, 19);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" font-family="sans-serif">
  <rect width="1280" height="720" fill="#d5d4cf"/>
  <rect x="232" y="58" width="816" height="604" rx="12" fill="white"/>
  <text x="640" y="84" text-anchor="middle" fill="#555" font-size="13">Synthetic screen · ${clock}</text>
  <text x="326" y="162" font-size="26" font-weight="bold">Contract renewal</text>
  <text x="326" y="215">Term</text><text x="326" y="241" fill="#555">The agreement renews for 12 months and starts on January 1.</text>
  <text x="326" y="289">Review meeting</text><rect x="320" y="296" width="620" height="26" rx="5" fill="#ececea"/>
  <text x="326" y="315">Both parties meet on Thursday at 2 PM to review the contract.</text>
  <text x="326" y="363">Delivery</text><text x="326" y="389" fill="#555">The final copy is ready before the end of the month.</text>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/** Synchronous inside one UserHub transaction. No relay stays open between frame requests. */
export function screenStep(state: ScreenState, input: ScreenRequest & Scope, now: number): ScreenReply | null {
  state.active = state.active.filter((entry) => {
    const end = entry.expires;
    if (now < end) return true;
    if (entry.phase === "session") record(state, entry, end, end < entry.start + SESSION_MS ? "lost" : "expired");
    return false;
  });
  const { userId, sessionId, targetId, bot, surface, mode } = input;
  if (mode !== "view") return null;
  if (input.action === "issue") {
    if (state.active.length >= 64) return null;
    const key = crypto.randomUUID();
    state.active.push({
      userId,
      sessionId,
      targetId,
      bot,
      surface,
      mode,
      key,
      start: now,
      expires: now + 30000,
      phase: "grant",
    });
    return { kind: "grant", key };
  }
  const entry = state.active.find(
    (e) =>
      e.key === input.key &&
      e.userId === userId &&
      e.sessionId === sessionId &&
      e.bot === bot &&
      e.targetId === targetId &&
      e.mode === mode &&
      e.surface === surface,
  );
  if (!entry) return null;
  if (input.action === "connect") {
    if (entry.phase !== "grant") return null;
    entry.phase = "session";
    entry.key = crypto.randomUUID();
    entry.start = now;
  } else if (entry.phase !== "session") return null;
  if (input.action === "disconnect") {
    state.active.splice(state.active.indexOf(entry), 1);
    record(state, entry, now, "disconnect");
    return { kind: "ended" };
  }
  entry.expires = Math.min(entry.start + SESSION_MS, now + LEASE_MS);
  return { kind: "picture", key: entry.key, remaining: entry.start + SESSION_MS - now, picture: picture(now) };
}
