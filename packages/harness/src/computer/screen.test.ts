import { it, expect } from "vite-plus/test";
import { blocksComputerRun, screenStep, type ScreenState } from "./screen";

const request = {
  userId: "owner",
  sessionId: "browser",
  bot: "chief-of-staff",
  targetId: "computer",
  mode: "view",
  surface: "web",
} as const;
it("binds a single use grant to the User, Surface, sign-in, Bot, target and mode for 30 seconds", () => {
  const state: ScreenState = { active: [], records: [] };
  const issue = screenStep(state, { ...request, action: "issue" }, 0);
  if (issue?.kind !== "grant") throw Error();
  const connect = { ...request, action: "connect", key: issue.key } as const;
  for (const change of [
    { userId: "other" },
    { sessionId: "other" },
    { bot: "other" },
    { targetId: "other" },
    { surface: "desktop" as const },
    { mode: "control" as never },
  ]) {
    expect(screenStep(state, { ...connect, ...change }, 1)).toBeNull();
  }
  expect(screenStep(state, connect, 30000)).toBeNull();
  const fresh = screenStep(state, { ...request, action: "issue" }, 30000);
  if (fresh?.kind !== "grant") throw Error();
  const start = { ...connect, key: fresh.key };
  const session = screenStep(state, start, 59999);
  expect(session?.kind).toBe("picture");
  expect(screenStep(state, start, 59999)).toBeNull();
  if (session?.kind !== "picture") throw Error();
  const frame = { ...request, action: "frame", key: session.key } as const;
  for (let now = 62999; now < 959998; now += 3000) expect(screenStep(state, frame, now)?.kind).toBe("picture");
  expect(screenStep(state, frame, 959998)?.kind).toBe("picture");
  expect(screenStep(state, frame, 959999)).toBeNull();
  expect(state.records).toEqual([{ targetId: "computer", mode: "view", start: 59999, end: 959999, reason: "expired" }]);
});

it("discards the session key and all picture data on disconnect", () => {
  const state: ScreenState = { active: [], records: [] };
  const issue = screenStep(state, { ...request, action: "issue" }, 0);
  if (issue?.kind !== "grant") throw Error();
  const session = screenStep(state, { ...request, action: "connect", key: issue.key }, 100);
  if (session?.kind !== "picture") throw Error();
  expect(JSON.stringify(state)).not.toContain("data:image");
  expect(screenStep(state, { ...request, action: "disconnect", key: session.key }, 500)).toEqual({ kind: "ended" });
  expect(state).toEqual({
    active: [],
    records: [{ targetId: "computer", mode: "view", start: 100, end: 500, reason: "disconnect" }],
  });
});

it("ends an unattended session within five seconds even when Disconnect never arrives", () => {
  const state: ScreenState = { active: [], records: [] };
  const grant = screenStep(state, { ...request, action: "issue" }, 0);
  if (grant?.kind !== "grant") throw Error();
  const session = screenStep(state, { ...request, action: "connect", key: grant.key }, 100);
  if (session?.kind !== "picture") throw Error();
  const frame = { ...request, action: "frame", key: session.key } as const;
  expect(screenStep(state, frame, 2000)?.kind).toBe("picture");
  expect(screenStep(state, frame, 7000)).toBeNull();
  expect(state.records[0]?.reason).toBe("lost");
  expect(state.records[0]?.end).toBeLessThanOrEqual(7000);
});

function open(state: ScreenState, sessionId: string) {
  const scope = { ...request, sessionId };
  const grant = screenStep(state, { ...scope, action: "issue" }, 0);
  if (grant?.kind !== "grant") throw Error();
  const session = screenStep(state, { ...scope, action: "connect", key: grant.key }, 0);
  if (session?.kind !== "picture") throw Error();
  return { ...scope, key: session.key };
}

it("allows one controller and returns to View only after two idle minutes and a 30 second notice", () => {
  const state: ScreenState = { active: [], records: [] };
  const a = open(state, "a");
  const b = open(state, "b");
  const take = { ...a, mode: "control", action: "take" } as const;
  const grant = screenStep(state, take, 0);
  expect(grant?.kind).toBe("grant");
  if (grant?.kind !== "grant") throw Error();
  const connect = { ...take, action: "control", grant: grant.key } as const;
  expect(screenStep(state, connect, 0)).toMatchObject({ control: { kind: "mine" } });
  expect(screenStep(state, connect, 0)).toBeNull();
  expect(screenStep(state, { ...take, ...b, mode: "control" }, 1)).toBeNull();
  expect(screenStep(state, { ...b, action: "frame" }, 1)).toMatchObject({
    control: { kind: "other", device: "Browser" },
  });
  const frame = (now: number) => screenStep(state, { ...a, action: "frame" }, now);
  for (let now = 3000; now < 120000; now += 3000) frame(now);
  expect(frame(119999)).toMatchObject({ control: { kind: "mine" } });
  expect(frame(120000)).toMatchObject({ control: { kind: "idle", seconds: 30 } });
  for (let now = 123000; now < 150000; now += 3000) frame(now);
  expect(frame(149999)).toMatchObject({ control: { kind: "idle", seconds: 1 } });
  expect(frame(150000)).toMatchObject({ control: { kind: "view" } });
});

it("moves control once, cancels the idle notice and releases control on disconnect", () => {
  const state: ScreenState = { active: [], records: [] };
  const a = open(state, "a");
  const b = open(state, "b");
  const held = (now: number) => blocksComputerRun(state, "computer", now);
  const take = { ...a, action: "take", mode: "control" } as const;
  const first = screenStep(state, take, 0);
  if (first?.kind !== "grant") throw Error();
  expect(held(0)).toBe(true);
  expect(blocksComputerRun(state, "another", 0)).toBe(false);
  const mine = screenStep(state, { ...take, action: "control", grant: first.key }, 0);
  if (mine?.kind !== "picture" || mine.control?.kind !== "mine") throw Error();
  const move = { ...b, mode: "control", action: "move", from: mine.control.id } as const;
  const grant = screenStep(state, move, 1);
  if (grant?.kind !== "grant") throw Error();
  expect(screenStep(state, { ...take, action: "keep", id: mine.control.id }, 1)).toBeNull();
  expect(screenStep(state, { ...take, action: "control", grant: grant.key }, 1)).toBeNull();
  const next = screenStep(state, { ...b, mode: "control", action: "control", grant: grant.key }, 1);
  if (next?.kind !== "picture" || next.control?.kind !== "mine") throw Error();
  expect(screenStep(state, { ...a, mode: "control", action: "move", from: mine.control.id }, 2)).toBeNull();
  const frame = (now: number) => screenStep(state, { ...b, action: "frame" }, now);
  for (let now = 3000; now <= 120000; now += 3000) frame(now);
  expect(frame(120001)).toMatchObject({ control: { kind: "idle" } });
  expect(screenStep(state, { ...b, mode: "control", action: "keep", id: next.control.id }, 120002)).toMatchObject({
    control: { kind: "mine" },
  });
  for (let now = 123000; now <= 150000; now += 3000) frame(now);
  expect(frame(150001)).toMatchObject({ control: { kind: "mine" } });
  expect(held(150001)).toBe(true);
  expect(held(154001)).toBe(false);
  expect(screenStep(state, { ...b, action: "disconnect" }, 150002)).toEqual({ kind: "ended" });
  expect(held(150002)).toBe(false);
});
