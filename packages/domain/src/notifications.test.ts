import { expect, it } from "vite-plus/test";
import {
  NOTIFICATION_CHOICES,
  NotificationSettings,
  UpdateNotificationSettingsInput,
  changeNotificationSettings,
  deskNotification,
  deskToast,
  desktopAlert,
  notificationApproval,
  notificationChoice,
} from "./notifications";

it("gives no Approve button to a notification of a Routine or Trigger change, a Coding Agent, an email, or an App tool", () => {
  const item = { type: "approval", refId: "apr_1", meta: { toolName: "echo_send" } };
  expect(notificationApproval(item, "cos")).toEqual({ approval: { bot: "cos", id: "apr_1" } });
  expect(notificationApproval({ ...item, meta: { toolName: "resume_routine" } }, "cos")).toEqual({});
  expect(notificationApproval({ ...item, meta: { toolName: "coding_agent" } }, "cos")).toEqual({});
  for (const toolName of [
    "send_email",
    "use_app_tool_with_approval",
    "use_app_tool",
    "choose_app_account",
    "use_mcp_tool",
    "create_trigger",
    "pause_trigger",
    "resume_trigger",
  ])
    expect(notificationApproval({ ...item, meta: { toolName } }, "cos")).toEqual({});
  expect(notificationApproval({ ...item, type: "missed-run" }, "cos")).toEqual({});
});

it("keeps each saved choice, and changes only results without `Needs you` to `Everything`", () => {
  const read = (needsYou: boolean, doneWhileAway: boolean) => {
    const saved = NotificationSettings.parse({ needsYou, doneWhileAway });
    return [saved.needsYou, saved.doneWhileAway, notificationChoice(saved)];
  };
  expect(read(true, false)).toEqual([true, false, "needs-you"]);
  expect(read(true, true)).toEqual([true, true, "everything"]);
  expect(read(false, false)).toEqual([false, false, "nothing"]);
  expect(read(false, true)).toEqual([true, true, "everything"]);
  // A new account.
  expect(notificationChoice(NotificationSettings.parse({}))).toBe("needs-you");
});

it("saves a card, and an earlier app can still turn off all notifications", () => {
  const start = NotificationSettings.parse({ weeklyWarning: 10 });
  const all = changeNotificationSettings(start, NOTIFICATION_CHOICES.everything);
  expect(all).toEqual({ ...start, needsYou: true, doneWhileAway: true });
  expect(notificationChoice(changeNotificationSettings(all, NOTIFICATION_CHOICES.nothing))).toBe("nothing");
  // The two switches of an earlier app send one value each.
  expect(changeNotificationSettings(all, { needsYou: false })).toEqual(all);
  const needsYou = changeNotificationSettings(all, { doneWhileAway: false });
  expect(notificationChoice(needsYou)).toBe("needs-you");
  expect(notificationChoice(changeNotificationSettings(needsYou, { needsYou: false }))).toBe("nothing");
});

it("gives a Desktop alert only for the items of the selected card, with buttons only for a request that they can show", () => {
  const bot = { name: "Alex", slug: "alex" };
  const alert = (type: string, choice: keyof typeof NOTIFICATION_CHOICES, more = {}) =>
    desktopAlert(
      { type, state: "open", refId: "apr_1", meta: { toolName: "echo_send" }, ...more } as never,
      NOTIFICATION_CHOICES[choice],
      bot,
    );
  expect(alert("approval", "needs-you")).toEqual({ title: "Alex", body: "Needs your approval.", approve: true });
  expect(alert("approval", "needs-you", { meta: { toolName: "terminal" } })).toMatchObject({ approve: false });
  expect(alert("profile-proposal", "needs-you")).toMatchObject({ approve: false });
  expect(alert("secret-request", "needs-you")).toMatchObject({ body: "Needs a key to continue.", approve: false });
  // The User saw it in the open chat, or answered it before the check.
  expect(alert("approval", "everything", { meta: { quiet: "1" } })).toBeNull();
  expect(alert("approval", "everything", { state: "resolved" })).toBeNull();
  for (const type of ["routine", "channel-reply"]) {
    expect(alert(type, "everything", { state: "resolved" })).toMatchObject({ approve: false });
    expect(alert(type, "needs-you", { state: "resolved" })).toBeNull();
  }
  for (const type of ["approval", "secret-request", "missed-run", "routine", "channel-reply"])
    expect(alert(type, "nothing")).toBeNull();
  // Usage and Dreaming have only their card on Desk.
  for (const type of ["usage-warning", "dreaming"]) expect(alert(type, "everything")).toBeNull();
});

it("notifies of a result only with `Everything`, and gives a usage warning its own Toast (#228)", () => {
  const item = (type: string, more = {}) => ({ type, state: "resolved", meta: {}, ...more }) as never;
  for (const [type, kind] of [
    ["routine", "routine-result"],
    ["channel-reply", "channel-reply"],
  ] as const) {
    const text = { kind, title: "Alex", body: "Finished something." };
    expect(deskNotification(item(type), NOTIFICATION_CHOICES.everything, "Alex")).toEqual(text);
    expect(deskNotification(item(type), NOTIFICATION_CHOICES["needs-you"], "Alex")).toBeNull();
    expect(deskNotification(item(type), NOTIFICATION_CHOICES.nothing, "Alex")).toBeNull();
    expect(deskNotification(item(type, { meta: { quiet: "1" } }), NOTIFICATION_CHOICES.everything, "Alex")).toBeNull();
  }
  const warning = item("usage-warning", { state: "open" });
  expect(deskToast(warning, NOTIFICATION_CHOICES["needs-you"], "Alex")).toMatchObject({
    body: "A usage limit is close.",
  });
  expect(deskToast(warning, NOTIFICATION_CHOICES.nothing, "Alex")).toBeNull();
  expect(deskNotification(warning, NOTIFICATION_CHOICES.everything, "Alex")).toBeNull();
});

it("saves only the quiet hours that change, off for a new account, and never `quietNow` (#237)", () => {
  const start = NotificationSettings.parse({});
  expect(start.quietHours).toEqual({ start: "22:00", end: "07:00", enabled: false });
  const on = changeNotificationSettings(start, { quietHours: { enabled: true } });
  expect(on.quietHours).toEqual({ start: "22:00", end: "07:00", enabled: true });
  const later = changeNotificationSettings(on, { quietHours: { start: "23:30" } });
  expect(later.quietHours).toEqual({ start: "23:30", end: "07:00", enabled: true });
  // A card and an earlier app do not send them.
  expect(changeNotificationSettings(later, NOTIFICATION_CHOICES.everything).quietHours).toEqual(later.quietHours);
  expect(UpdateNotificationSettingsInput.safeParse({ quietHours: { start: "25:00" } }).success).toBe(false);
  expect(UpdateNotificationSettingsInput.parse({ quietNow: true })).toEqual({});
});
