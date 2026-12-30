import type { ScreenRequest, ScreenReply, ScreenControl } from "@duckbot/domain";

type Scope = Pick<ScreenRequest, "surface" | "bot" | "targetId" | "mode"> & {
  userId: string;
  sessionId: string;
  device?: string;
};
type Entry = Scope & { control?: Controller; key: string; start: number; expires: number; phase: "grant" | "session" };
interface RecordEntry {
  targetId: string;
  mode: "view" | "control";
  start: number;
  end: number;
  reason: "expired" | "disconnect" | "lost" | "released" | "moved" | "idle";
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

const IDLE_MS = 120000;
const NOTICE_MS = 30000;
type Controller = { grant: string; expires: number } | { id: string; last: number; start: number };

function controller(state: ScreenState, targetId: string, now: number) {
  return state.active.find((e) => {
    const c = e.control;
    return (
      e.targetId === targetId &&
      e.expires > now &&
      c &&
      ("grant" in c ? c.expires > now : c.last + IDLE_MS + NOTICE_MS > now)
    );
  });
}

export function blocksComputerRun(state: ScreenState | undefined, targetId: string, now: number) {
  return !!state && !!controller(state, targetId, now);
}

function status(entry: Entry, owner: Entry | undefined, now: number): ScreenControl {
  const c = owner?.control;
  if (!owner || !c || !("id" in c)) return { kind: "view" };
  if (entry !== owner)
    return { kind: "other", device: owner.device ?? (owner.surface === "web" ? "Browser" : "Desktop"), id: c.id };
  const elapsed = now - c.last;
  if (elapsed < IDLE_MS) return { kind: "mine", id: c.id };
  return { kind: "idle", id: c.id, seconds: Math.ceil((IDLE_MS + NOTICE_MS - elapsed) / 1000) };
}

function release(state: ScreenState, entry: Entry, now: number, reason: RecordEntry["reason"]) {
  const c = entry.control;
  if (c && "id" in c) record(state, { ...entry, start: c.start, mode: "control" }, now, reason);
  delete entry.control;
}

/** A test frame. Only the clock changes. Never interpolate data from a Computer or a User. */
function picture(now: number) {
  const clock = new Date(now).toISOString().slice(11, 19);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="716" font-family="sans-serif" fill="#242424">
  <rect width="960" height="716" rx="12" fill="white"/>
  <path fill="#efefef" d="M0 12Q0 0 12 0H948Q960 0 960 12V36H0Z"/>
  <g fill="#bbb"><circle cx="19" cy="18" r="5"/><circle cx="35" cy="18" r="5"/><circle cx="51" cy="18" r="5"/></g>
  <text x="480" y="23" text-anchor="middle" fill="#555" font-size="13">Synthetic screen · ${clock}</text>
  <text x="134" y="116" font-size="28" font-weight="bold">Contract renewal</text>
  <rect x="128" y="246" width="704" height="28" rx="5" fill="#ececea"/>
  <g font-size="16" font-weight="bold">
    <text x="134" y="164">Term</text>
    <text x="134" y="239">Review meeting</text>
    <text x="134" y="314">Delivery</text>
    <text x="134" y="389">Notice</text>
  </g>
  <g font-size="16" fill="#555">
    <text x="134" y="192">The agreement renews for 12 months and starts on January 1.</text>
    <text x="134" y="267" fill="#222">Both parties meet on Thursday at 2 PM to review the contract.</text>
    <text x="134" y="342">The final copy is ready for both parties before the end of the month.</text>
    <text x="134" y="417">Either party can end the agreement with 30 days of written notice.</text>
  </g>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/** Synchronous inside one UserHub transaction. No relay stays open between frame requests. */
export function screenStep(
  state: ScreenState,
  input: ScreenRequest & Scope & { allowed?: boolean },
  now: number,
): ScreenReply | null {
  state.active = state.active.filter((entry) => {
    const end = entry.expires;
    const c = entry.control;
    if (c && "id" in c && c.last + IDLE_MS + NOTICE_MS <= Math.min(now, end))
      release(state, entry, c.last + IDLE_MS + NOTICE_MS, "idle");
    if (c && "grant" in c && now >= c.expires) delete entry.control;
    if (now < end) return true;
    release(state, entry, end, "lost");
    if (entry.phase === "session") record(state, entry, end, end < entry.start + SESSION_MS ? "lost" : "expired");
    return false;
  });
  const { userId, sessionId, targetId, bot, surface, mode } = input;
  if (mode === "control" && ["issue", "connect", "frame", "disconnect"].includes(input.action)) return null;
  if (input.action === "issue") {
    if (state.active.length >= 64) return null;
    const key = crypto.randomUUID();
    state.active.push({
      device: input.device,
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
      e.mode === "view" &&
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
    release(state, entry, now, "disconnect");
    state.active.splice(state.active.indexOf(entry), 1);
    record(state, entry, now, "disconnect");
    return { kind: "ended" };
  }
  if (input.allowed === false) {
    release(state, entry, now, "released");
    if (mode === "control") return null;
  }
  const owner = controller(state, targetId, now);
  if (mode === "control") {
    const c = owner?.control;
    switch (input.action) {
      case "move":
      case "take": {
        if (input.action === "move") {
          if (!owner || owner === entry || !c || !("id" in c) || c.id !== input.from) return null;
          release(state, owner, now, "moved");
        } else if (owner) return null;
        const grant = crypto.randomUUID();
        entry.control = { grant, expires: now + 30000 };
        return { kind: "grant", key: grant };
      }
      case "control":
        if (entry !== owner || !c || !("grant" in c) || c.grant !== input.grant) return null;
        entry.control = { id: crypto.randomUUID(), last: now, start: now };
        break;
      case "keep":
      case "release":
        if (entry !== owner || !c || !("id" in c) || c.id !== input.id) return null;
        if (input.action === "release") release(state, entry, now, "released");
        else c.last = now;
        break;
      default:
        return null;
    }
  }
  entry.expires = Math.min(entry.start + SESSION_MS, now + LEASE_MS);
  return {
    kind: "picture",
    key: entry.key,
    remaining: entry.start + SESSION_MS - now,
    control: input.allowed === false ? undefined : status(entry, controller(state, targetId, now), now),
    picture: picture(now),
  };
}
