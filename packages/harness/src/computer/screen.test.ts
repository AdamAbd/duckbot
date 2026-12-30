import { it, expect } from "vite-plus/test";
import { screenStep, type ScreenState } from "./screen";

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
