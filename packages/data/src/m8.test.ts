import { describe, expect, it } from "vite-plus/test";
import { ApiError } from "./client";
import { answerNotificationAction, notificationActionMessage } from "./notification-actions";
import { createDocumentTheme } from "./platform";

/** A tiny server ApprovalStore: one answer per Approval, a second answer is 409. */
function fakeServer() {
  const answered = new Map<string, boolean>();
  const calls: Array<{ bot: string; id: string; approved: boolean }> = [];
  const api = {
    getDeskItem: async (id: string) => {
      if (id === "desk_routine") return { id, type: "routine", state: "resolved", refId: "run_1", meta: {} } as never;
      return {
        id,
        type: "approval",
        state: answered.has("apr_1") ? "resolved" : "open",
        refId: "apr_1",
        meta: { approvalId: "apr_1" },
      } as never;
    },
    resolveApproval: async (bot: string, id: string, body: { approved: boolean }) => {
      calls.push({ bot, id, approved: body.approved });
      if (answered.has(id)) throw new ApiError(409, "conflict", "Already answered");
      answered.set(id, body.approved);
      return {} as never;
    },
  };
  return { api, answered, calls };
}

describe("M8 notification actions -> server ApprovalStore", () => {
  it("Approve sends exactly one answer to the server", async () => {
    const s = fakeServer();
    const result = await answerNotificationAction(s.api, {
      deskItemId: "desk_1",
      bot: "chief-of-staff",
      action: "approve",
    });
    expect(result).toEqual({ status: "approved" });
    expect(s.calls).toEqual([{ bot: "chief-of-staff", id: "apr_1", approved: true }]);
    expect(notificationActionMessage(result)).toBe("Approved.");
  });

  it("a second answer fails: already answered on Desk, or a 409 race", async () => {
    const s = fakeServer();
    await answerNotificationAction(s.api, { deskItemId: "desk_1", bot: "chief-of-staff", action: "approve" });
    const second = await answerNotificationAction(s.api, {
      deskItemId: "desk_1",
      bot: "chief-of-staff",
      action: "deny",
    });
    expect(second).toEqual({ status: "already-answered" });
    expect(s.answered.get("apr_1")).toBe(true);

    // Race: the Desk item still looks open, but the server already has an answer.
    const race = fakeServer();
    race.answered.set("apr_1", true);
    const stale = {
      ...race.api,
      getDeskItem: async (id: string) => ({ id, type: "approval", state: "open", refId: "apr_1", meta: {} }) as never,
    };
    expect(await answerNotificationAction(stale, { deskItemId: "desk_1", bot: "b", action: "deny" })).toEqual({
      status: "already-answered",
    });
    expect(race.answered.get("apr_1")).toBe(true);
    expect(notificationActionMessage({ status: "already-answered" })).toBe("This was already answered.");
  });

  it("Deny, Open, and non-approval items", async () => {
    const s = fakeServer();
    expect(await answerNotificationAction(s.api, { deskItemId: "desk_1", bot: "b", action: "deny" })).toEqual({
      status: "denied",
    });
    expect(await answerNotificationAction(s.api, { deskItemId: "desk_9", bot: "b", action: "open" })).toEqual({
      status: "open",
      deskItemId: "desk_9",
    });
    expect(await answerNotificationAction(s.api, { deskItemId: "desk_routine", bot: "b", action: "approve" })).toEqual({
      status: "not-an-approval",
    });
    // A notification does not show the values of these actions, so `Approve` only opens Desk.
    for (const toolName of ["create_routine", "create_trigger", "terminal", "run_skill_script", "publish_report"]) {
      const change = {
        ...s.api,
        getDeskItem: async (id: string) =>
          ({ id, type: "approval", state: "open", refId: "apr_r", meta: { toolName } }) as never,
      };
      expect(await answerNotificationAction(change, { deskItemId: "desk_r", bot: "b", action: "approve" })).toEqual({
        status: "open",
        deskItemId: "desk_r",
      });
    }
    expect(s.answered.has("apr_r")).toBe(false);
    const broken = { ...s.api, getDeskItem: async () => Promise.reject(new Error("offline")) };
    expect(await answerNotificationAction(broken, { deskItemId: "d", bot: "b", action: "approve" })).toEqual({
      status: "failed",
    });
  });
});

function fakeDom(prefersDark: boolean) {
  const classes = new Set<string>();
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const doc = {
    documentElement: {
      classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
      style: { colorScheme: "" },
      dataset: {} as Record<string, string>,
    },
  } as unknown as Document;
  const query = {
    matches: prefersDark,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.delete(l),
  };
  return {
    doc,
    media: () => query as unknown as MediaQueryList,
    classes,
    listeners,
    osChange: (dark: boolean) => listeners.forEach((l) => l({ matches: dark })),
  };
}

describe("M8 document theme (web, Desktop WebView)", () => {
  it("System follows the OS, live", () => {
    const dom = fakeDom(true);
    const apply = createDocumentTheme(dom.doc, dom.media);
    apply("system");
    expect(dom.classes.has("dark")).toBe(true);
    dom.osChange(false);
    expect(dom.classes.has("dark")).toBe(false);
  });

  it("reports each theme that it paints", () => {
    const dom = fakeDom(true);
    const painted: string[] = [];
    const apply = createDocumentTheme(dom.doc, dom.media, (theme) => painted.push(theme));
    apply("system");
    dom.osChange(false);
    apply("dark");
    expect(painted).toEqual(["dark", "light", "dark"]);
  });

  it("a stored choice wins over the OS and stops following it", () => {
    const dom = fakeDom(true);
    const apply = createDocumentTheme(dom.doc, dom.media);
    apply("system");
    apply("light");
    expect(dom.classes.has("dark")).toBe(false);
    expect(dom.listeners.size).toBe(0);
    dom.osChange(true);
    expect(dom.classes.has("dark")).toBe(false);
    apply("dark");
    expect(dom.classes.has("dark")).toBe(true);
    expect(dom.doc.documentElement.style.colorScheme).toBe("dark");
  });
});
