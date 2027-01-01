import { expect, it } from "vite-plus/test";
import { testTime } from "./bot-status.web";

it("uses the owner's date and a 24-hour clock across midnight", () => {
  const now = new Date("2027-01-01T02:00:00Z");
  const at = "2026-12-31T23:14:55Z";
  expect(testTime(at, "Asia/Jakarta", now, false)).toBe("today at 06:14");
  expect(testTime(at, "Asia/Jakarta", now, true)).toBe("Today at 06:14");
  expect(testTime(at, "UTC", now, true)).toBe("Thu 31 Dec at 23:14");
});
