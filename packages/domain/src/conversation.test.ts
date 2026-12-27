import { describe, expect, it } from "vite-plus/test";
import { messageTime } from "./conversation";

describe("messageTime", () => {
  // Sunday 27 December 2026, 08:30 in Jakarta and 20:30 on Saturday in New York.
  const now = new Date("2026-12-27T01:30:00Z");
  it.each([
    ["2026-12-27T01:05:00Z", "Asia/Jakarta", "08:05"],
    // The same instant is today in one timezone and yesterday in the other one.
    ["2026-12-26T16:59:00Z", "Asia/Jakarta", "Sat"],
    ["2026-12-26T16:59:00Z", "America/New_York", "11:59"],
    ["2026-12-26T17:00:00Z", "Asia/Jakarta", "00:00"],
    // Seven days ago has the name of today, so it shows the date.
    ["2026-12-21T03:00:00Z", "Asia/Jakarta", "Mon"],
    ["2026-12-20T03:00:00Z", "Asia/Jakarta", "20 Dec"],
    ["2025-12-27T03:00:00Z", "Asia/Jakarta", "27 Dec 2025"],
    ["2026-12-27T01:31:00Z", "Asia/Jakarta", "08:31"],
  ])("%s in %s shows %s", (at, zone, text) => {
    expect(messageTime(at, now, zone)).toBe(text);
  });

  it("counts calendar days on a day with 23 hours", () => {
    // New York starts daylight saving time on 8 March 2026.
    expect(messageTime("2026-03-08T04:30:00Z", new Date("2026-03-09T04:30:00Z"), "America/New_York")).toBe("Sat");
    expect(messageTime("2026-03-08T05:30:00Z", new Date("2026-03-09T03:30:00Z"), "America/New_York")).toBe("00:30");
  });
});
