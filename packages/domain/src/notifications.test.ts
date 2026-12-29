import { expect, it } from "vite-plus/test";
import {
  NOTIFICATION_CHOICES,
  NotificationSettings,
  changeNotificationSettings,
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
