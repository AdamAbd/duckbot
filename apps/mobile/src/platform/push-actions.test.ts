import { ApiError, type ApiClient } from "@duckbot/data";
import { describe, expect, it, vi } from "vite-plus/test";
import { answerFromPush, pushTarget } from "./push-actions";

describe("pushTarget", () => {
  it("opens only same-app paths", () => {
    expect(pushTarget({ url: "/desk?item=d1" })).toBe("/desk?item=d1");
    expect(pushTarget({ url: "https://evil.example/x" })).toBe("/desk");
    expect(pushTarget({ url: "//evil.example" })).toBe("/desk");
    expect(pushTarget({ url: "/\\evil" })).toBe("/desk");
  });

  it.each(["approval-needed", "secret-needed", "routine-result", "channel-reply"])(
    "targets the exact %s Desk card",
    (kind) => {
      expect(pushTarget({ kind, url: "/desk", deskItemId: "d&x=1", approvalId: "other" })).toBe("/desk?item=d%26x%3D1");
      expect(pushTarget({ url: "/chat/chief", deskItemId: "d" })).toBe("/chat/chief");
    },
  );

  it("falls back to the Desk item, then to Approvals", () => {
    expect(pushTarget({ deskItemId: "d 1" })).toBe("/desk?item=d%201");
    expect(pushTarget({ approvalId: "apr_1" })).toBe("/desk?type=approval");
  });
});

describe("answerFromPush", () => {
  const api = (resolveApproval: ApiClient["resolveApproval"], toolName = "echo_send") =>
    ({ resolveApproval, getDeskItem: async () => ({ meta: { toolName } }) }) as unknown as ApiClient;

  it("calls the approval route; the server decides", async () => {
    const resolve = vi.fn(async () => ({}) as never);
    const data = { bot: "chief-of-staff", approvalId: "apr_1", deskItemId: "desk_1" };
    expect(await answerFromPush(api(resolve), { action: "approve", data })).toBe("done");
    expect(await answerFromPush(api(resolve), { action: "deny", data })).toBe("done");
    expect(resolve.mock.calls).toEqual([
      ["chief-of-staff", "apr_1", { approved: true }],
      ["chief-of-staff", "apr_1", { approved: false }],
    ]);
  });

  it("skips taps and incomplete payloads, and reports an answered Approval as stale", async () => {
    const resolve = vi.fn(async () => {
      throw new ApiError(409, "conflict", "Already answered");
    });
    expect(await answerFromPush(api(resolve), { action: "open", data: { bot: "b", approvalId: "a" } })).toBe("skipped");
    expect(await answerFromPush(api(resolve), { action: "approve", data: { bot: "b" } })).toBe("skipped");
    const data = { bot: "b", approvalId: "a", deskItemId: "d" };
    expect(await answerFromPush(api(resolve), { action: "approve", data })).toBe("stale");
  });

  it("opens the request after Approve on an earlier notification of a command or a Skill script (#267)", async () => {
    const resolve = vi.fn(async () => ({}) as never);
    const data = { bot: "b", approvalId: "a", deskItemId: "d" };
    for (const tool of ["terminal", "run_skill_script"])
      expect(await answerFromPush(api(resolve, tool), { action: "approve", data })).toBe("open");
    expect(await answerFromPush(api(resolve), { action: "approve", data: { bot: "b", approvalId: "a" } })).toBe("open");
    expect(resolve).not.toHaveBeenCalled();
    expect(await answerFromPush(api(resolve, "terminal"), { action: "deny", data })).toBe("done");
  });
});
