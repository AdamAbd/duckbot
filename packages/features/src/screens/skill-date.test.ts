import { afterEach, expect, it, vi } from "vite-plus/test";
import { skillDate } from "./skill-date";

afterEach(() => vi.unstubAllEnvs());

it("keeps a catalog day for a User west of UTC", () => {
  vi.stubEnv("TZ", "America/New_York");
  expect(skillDate("2026-12-25")).toBe("25 Dec 2026");
});

it("shows the day of the User for an installation time", () => {
  vi.stubEnv("TZ", "Asia/Jakarta");
  expect(skillDate("2026-12-24T18:30:00.000Z")).toBe("25 Dec 2026");
});
