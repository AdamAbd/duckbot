import { expect, it } from "vite-plus/test";
import { notificationApproval } from "./notifications";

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
