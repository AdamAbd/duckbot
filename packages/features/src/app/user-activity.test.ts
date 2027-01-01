import { HOUR_MS } from "@duckbot/domain";
import type { ApiClient } from "@duckbot/data";
import { expect, it, vi } from "vite-plus/test";
import { reportUserActivity } from "./user-activity";

it("shares pending visits, separates Users and remembers only successful calls", async () => {
  const userActivity = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true });
  const api = { userActivity } as unknown as ApiClient;
  vi.useFakeTimers({ toFake: ["Date"], now: 0 });
  try {
    await Promise.all([reportUserActivity(api, "a"), reportUserActivity(api, "a")]);
    expect(userActivity).toHaveBeenCalledTimes(1);
    await reportUserActivity(api, "a");
    await reportUserActivity(api, "b");
    expect(userActivity).toHaveBeenCalledTimes(3);
    vi.setSystemTime(HOUR_MS - 1);
    await reportUserActivity({ userActivity } as unknown as ApiClient, "a");
    await reportUserActivity(api, "a");
    expect(userActivity).toHaveBeenCalledTimes(3);
    vi.setSystemTime(HOUR_MS);
    await reportUserActivity(api, "a");
    expect(userActivity).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});
