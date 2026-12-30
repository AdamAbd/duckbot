import { expect, it } from "vite-plus/test";
import { recordActivity } from "../../../../packages/harness/src/observability/activity";
import { adminAnalytics } from "./admin-analytics";
import { testD1 } from "./test-d1";

it("counts distinct active Users, retries and returns without collecting content", async () => {
  const { d1, binding } = testD1();
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T12:00Z");
  const day = 86400000;
  const privateValues = {
    chat: "private-chat",
    memory: "private-memory",
    profile: "private-profile",
    secret: "private-secret",
  };
  for (const [id, date] of [
    ["user-one", now - 15 * day],
    ["user-two", now],
  ] as const) {
    d1.prepare("INSERT INTO user(id,name,email,created_at) VALUES(?,?,?,?)").run(
      id,
      privateValues.profile,
      id + "@example.test",
      date,
    );
  }
  const run = {
    ...privateValues,
    userId: "user-one",
    botId: privateValues.memory,
    runId: privateValues.secret,
    failed: true,
  };
  await recordActivity(db, { userId: "user-one", ...privateValues }, now - 8 * day);
  await recordActivity(db, run, now);
  await recordActivity(db, run, now);
  await recordActivity(db, { ...run, failed: false }, now + day);
  await recordActivity(db, { userId: "user-two", ...privateValues }, now);
  const report = await adminAnalytics(db, 30, now);
  expect(report).toMatchObject({ total: 2, active: 2, today: 2, week: 2, joined: 2, runs: 1, failed: 1 });
  expect(report.days).toHaveLength(30);
  expect(report.days.at(-1)).toEqual({ date: "2026-12-30", active: 2, joined: 1 });
  expect(report.cohorts[0]?.weeks[0]).toBe(100);
  expect(JSON.stringify(report)).not.toContain("user-");
  const rows = d1.prepare("SELECT * FROM admin_activity").all();
  expect(rows).toHaveLength(3);
  expect(Object.keys(rows[0]!)).toEqual(["user_id", "date"]);
  const runs = d1.prepare("SELECT * FROM admin_runs").all();
  for (const value of Object.values(privateValues)) expect(JSON.stringify({ report, rows, runs })).not.toContain(value);
  d1.exec("DELETE FROM user WHERE id='user-one'");
  expect(d1.prepare("SELECT * FROM admin_activity").all()).toEqual([{ user_id: "user-two", date: "2026-12-30" }]);
  expect(d1.prepare("SELECT * FROM admin_runs").all()).toEqual([]);
});

it("uses UTC dates, matches the previous period and omits unfinished return weeks", async () => {
  const { d1, binding } = testD1();
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T00:00Z");
  d1.prepare("INSERT INTO user(id,name,email,created_at) VALUES('u','A','a@example.test',?)").run(now - 7 * 86400000);
  await recordActivity(db, { userId: "u" }, now - 7 * 86400000);
  await recordActivity(db, { userId: "u" }, now - 1);
  await recordActivity(db, { userId: "u" }, now);
  const report = await adminAnalytics(db, 7, now);
  expect(report).toMatchObject({ active: 1, week: 1, today: 1, joined: 0, previous: { active: 1, joined: 1 } });
  expect(report.days[0]?.date).toBe("2026-12-24");
  expect(report.days.slice(-2).map((day) => day.active)).toEqual([1, 1]);
  expect(report.cohorts).toEqual([]);
  expect((await adminAnalytics(db, 90, now)).days).toHaveLength(90);
});
