import { expect, it } from "vite-plus/test";
import { notificationApproval } from "./notifications";

it("gives no Approve button to a notification of a Routine change, a Coding Agent, or an email", () => {
  const item = { type: "approval", refId: "apr_1", meta: { toolName: "echo_send" } };
  expect(notificationApproval(item, "cos")).toEqual({ approval: { bot: "cos", id: "apr_1" } });
  expect(notificationApproval({ ...item, meta: { toolName: "resume_routine" } }, "cos")).toEqual({});
  expect(notificationApproval({ ...item, meta: { toolName: "coding_agent" } }, "cos")).toEqual({});
  expect(notificationApproval({ ...item, meta: { toolName: "send_email" } }, "cos")).toEqual({});
  expect(notificationApproval({ ...item, type: "missed-run" }, "cos")).toEqual({});
});
