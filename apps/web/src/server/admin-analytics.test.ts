import { expect, it, vi } from "vite-plus/test";
import {
  activity,
  deliverActivity,
  type PendingActivity,
} from "../../../../packages/harness/src/observability/activity";
import { measureService } from "../../../../packages/harness/src/observability/health";
import { adminAnalytics } from "./admin-analytics";
import { testD1 } from "./test-d1";

const noRetry = async () => {
  throw new Error("Unexpected retry");
};

function analyticsD1() {
  const db = testD1();
  db.d1.exec("CREATE TABLE d1_migrations(name TEXT, applied_at TEXT)");
  db.d1.exec("INSERT INTO d1_migrations VALUES('0021_admin_activity.sql','2026-01-01 00:00:00')");
  return db;
}

it("counts distinct active Users, retries and returns without collecting content", async () => {
  const { d1, binding } = analyticsD1();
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
    origin: "routine" as const,
    failed: true,
  };
  await deliverActivity(db, "user-one", activity(now - 8 * day), noRetry);
  await deliverActivity(db, run.userId, activity(now, run), noRetry);
  await deliverActivity(db, run.userId, activity(now, run), noRetry);
  await deliverActivity(db, run.userId, activity(now + day, { ...run, failed: false }), noRetry);
  await deliverActivity(db, "user-two", activity(now), noRetry);
  d1.exec("INSERT INTO admin_apps VALUES('user-one','gmail'),('user-two','gmail'),('user-two','github')");
  const report = await adminAnalytics(db, 30, now);
  expect(report.apps).toEqual([
    { label: "Gmail", count: 2 },
    { label: "GitHub", count: 1 },
  ]);
  expect(report.features.slice(0, 2)).toEqual([
    { label: "Chat", count: 2 },
    { label: "Routines", count: 1 },
  ]);
  expect(report).toMatchObject({ total: 2, active: 2, today: 2, week: 2, joined: 2, runs: 1, failed: 1 });
  expect(report.starts).toEqual([{ label: "A Routine", count: 1 }]);
  expect(report.days).toHaveLength(30);
  expect(report.days.at(-1)).toEqual({ date: "2026-12-30", active: 2, joined: 1, failed: 1 });
  expect(report.cohorts[0]?.weeks[0]).toBe(100);
  expect(JSON.stringify(report)).not.toContain("user-");
  const rows = d1.prepare("SELECT * FROM admin_activity").all();
  expect(rows).toHaveLength(3);
  expect(Object.keys(rows[0]!)).toEqual(["user_id", "date"]);
  const runs = d1.prepare("SELECT * FROM admin_runs").all();
  const features = d1.prepare("SELECT * FROM admin_features").all();
  const apps = d1.prepare("SELECT * FROM admin_apps").all();
  for (const value of Object.values(privateValues))
    expect(JSON.stringify({ report, rows, runs, features, apps })).not.toContain(value);
  d1.exec("DELETE FROM user WHERE id='user-one'");
  expect(d1.prepare("SELECT * FROM admin_activity").all()).toEqual([{ user_id: "user-two", date: "2026-12-30" }]);
  expect(d1.prepare("SELECT * FROM admin_runs").all()).toEqual([]);
});

it("uses UTC dates, matches the previous period and omits unfinished return weeks", async () => {
  const { d1, binding } = analyticsD1();
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T00:00Z");
  d1.prepare("INSERT INTO user(id,name,email,created_at) VALUES('u','A','a@example.test',?)").run(now - 7 * 86400000);
  await deliverActivity(db, "u", activity(now - 7 * 86400000), noRetry);
  await deliverActivity(db, "u", activity(now - 1), noRetry);
  await deliverActivity(db, "u", activity(now), noRetry);
  const report = await adminAnalytics(db, 7, now);
  expect(report).toMatchObject({ active: 1, week: 1, today: 1, joined: 0, previous: { active: 1, joined: 1 } });
  expect(report.days[0]?.date).toBe("2026-12-24");
  expect(report.days.slice(-2).map((day) => day.active)).toEqual([1, 1]);
  expect(report.cohorts).toEqual([]);
  expect((await adminAnalytics(db, 90, now)).days).toHaveLength(90);
});

it("keeps the original UTC day when D1 loses a write response", async () => {
  const { d1, binding } = analyticsD1();
  const at = Date.parse("2026-12-29T23:59:59Z");
  d1.exec("INSERT INTO user(id,name,email) VALUES('u','A','a@example.test')");
  let attempts = 0;
  const db = {
    ...binding,
    batch: async (list: Parameters<typeof binding.batch>[0]) => {
      if (++attempts === 1) throw new Error("Unavailable");
      const result = await binding.batch(list);
      if (attempts === 2) throw new Error("Lost response");
      return result;
    },
  } as unknown as D1Database;
  await deliverActivity(db, "u", activity(at, { botId: "b", runId: "r", failed: true }), noRetry);
  expect(attempts).toBe(3);
  expect(d1.prepare("SELECT date,failed FROM admin_runs").all()).toEqual([{ date: "2026-12-29", failed: 1 }]);
  expect(d1.prepare("SELECT date FROM admin_activity").all()).toEqual([{ date: "2026-12-29" }]);
});

it("keeps signup history but excludes unobserved return weeks after an upgrade", async () => {
  const { d1, binding } = analyticsD1();
  const now = Date.parse("2026-12-30T12:00Z");
  d1.exec("UPDATE d1_migrations SET applied_at='2026-12-28 03:00:00'");
  d1.prepare("INSERT INTO user(id,name,email,created_at) VALUES('u','A','a@example.test',?)").run(now - 21 * 86400000);
  const report = await adminAnalytics(binding as unknown as D1Database, 30, now);
  expect(report.joined).toBe(1);
  expect(report.cohorts).toEqual([]);
  expect(report.activitySince).toBe("2026-12-28");
});

it("retries a longer outage with a content-free alarm and respects account removal", async () => {
  const { d1, binding } = analyticsD1();
  d1.exec("INSERT INTO user(id,name,email) VALUES('u','A','a@example.test')");
  const offline = {
    prepare: () => {
      throw new Error("offline");
    },
  } as unknown as D1Database;
  const event = { userId: "u", botId: "private-bot", runId: "private-run", failed: false };
  const retry = vi.fn();
  const alarms: PendingActivity[] = [];
  const item = activity(Date.parse("2026-12-29T23:59:59Z"), event);
  await deliverActivity(offline, event.userId, item, async () => {
    alarms.push(item);
  });
  expect(alarms).toHaveLength(1);
  expect(alarms[0]).toEqual({ date: "2026-12-29", digest: expect.stringMatching(/^[a-f0-9]{64}$/), failed: false });
  const db = binding as unknown as D1Database;
  await deliverActivity(db, "u", alarms[0]!, retry);
  expect(d1.prepare("SELECT date FROM admin_activity").all()).toEqual([{ date: "2026-12-29" }]);
  d1.exec("DELETE FROM user WHERE id='u'");
  await deliverActivity(db, "u", alarms[0]!, retry);
  expect(retry).not.toHaveBeenCalled();
  expect(d1.prepare("SELECT * FROM admin_activity").all()).toEqual([]);
  expect(d1.prepare("SELECT * FROM admin_runs").all()).toEqual([]);
});

it("counts each failed Run once by day and fixed reason without disclosing unknown codes", async () => {
  const { d1, binding } = analyticsD1();
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T12:00Z");
  d1.exec("INSERT INTO user(id,name,email,created_at) VALUES('owner','Name','owner@example.test',0)");
  for (const code of ["model_rate_limit", "private-chat", "model_rate_limit"]) {
    const run = { botId: "bot", runId: code, failed: true, code };
    const event = activity(now, run);
    expect(JSON.stringify(event)).not.toContain("private-chat");
    await deliverActivity(db, "owner", event, noRetry);
  }
  const report = await adminAnalytics(db, 7, now);
  expect(report.days.map((day) => day.failed)).toEqual([0, 0, 0, 0, 0, 0, 2]);
  expect(report.reasons).toEqual([
    { label: "Model limit reached", count: 1 },
    { label: "Other", count: 1 },
  ]);
  expect(JSON.stringify(d1.prepare("SELECT * FROM admin_runs").all())).not.toContain("private-chat");
});

it("ranks the biggest relative delay first and ignores expired and missing samples", async () => {
  const { d1, binding } = analyticsD1();
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T12:00Z");
  await measureService(db, "Chat", now - 12000, now);
  await measureService(db, "Routines", now - 500, now);
  await measureService(db, "Email", now - 360000, now);
  await measureService(db, "Email", now - 2, now - 1);
  await measureService(db, "Notifications", now - 86455001, now - 86400001);
  const report = await adminAnalytics(db, 7, now);
  expect(report.services).toEqual([
    { label: "Email", state: "Slow", duration: 360000 },
    { label: "Chat", state: "Slow", duration: 12000 },
    { label: "Routines", state: "Working", duration: 500 },
    { label: "Notifications", state: "No data yet", duration: null },
  ]);
  await measureService(db, "Email", now - 100, now + 1);
  const recovered = await adminAnalytics(db, 30, now + 1);
  expect(recovered.services[0]?.label).toBe("Chat");
  expect(recovered.services.find((s) => s.label === "Email")?.state).toBe("Working");
  await measureService(db, "Notifications", now - 8000, now);
  const timeout = await adminAnalytics(db, 7, now + 1);
  expect(timeout.services[0]).toEqual({ label: "Notifications", duration: 8000, state: "Slow" });
  d1.exec("DELETE FROM admin_health");
  expect((await adminAnalytics(db, 7, now)).services.every((s) => s.state === "No data yet")).toBe(true);
});

it("counts the first addition across versions and only feature use by active Users", async () => {
  const { d1, binding } = analyticsD1();
  d1.exec(`INSERT INTO user(id,name,email) VALUES('u','A','a@example.test'),('v','B','b@example.test');
 INSERT INTO admin_activity VALUES('u','2026-12-29'),('v','2026-12-10');
 INSERT INTO admin_features VALUES('u','2026-12-30','Skills'),('v','2026-12-30','Skills');
 INSERT INTO skill_catalog(id,repo,path,commit_sha,status,revision,metadata) VALUES
 ('old','acme/tools','files','a','off',1,'{"name":"Files"}'),('new','acme/tools','files','b','live',1,'{"name":"Files"}');
 INSERT INTO admin_skill_events(user_id,catalog_id,action,date) VALUES
 ('u','old','added','2026-12-10'),('u','new','added','2026-12-29'),('v','new','added','2026-12-30');`);
  const db = binding as unknown as D1Database;
  const now = Date.parse("2026-12-30T12:00Z");
  const week = await adminAnalytics(db, 7, now);
  expect(week.topSkills).toEqual([{ label: "Files", count: 1 }]);
  expect(week.features[0]).toEqual({ label: "Skills", count: 1 });
  const month = await adminAnalytics(db, 30, now);
  expect(month.topSkills).toEqual([{ label: "Files", count: 2 }]);
  expect(month.features[0]).toEqual({ label: "Skills", count: 2 });
});

it("counts a ready-made Bot once per User across copies without exposing private names", async () => {
  const { d1, binding } = analyticsD1();
  const db = binding as unknown as D1Database;
  d1.exec(`INSERT INTO user(id,name,email) VALUES('person','Private','person@example.test');
    INSERT INTO ready_bots(revision,id,version,draft,publication) VALUES('rev','12345678-1234-4123-8123-123456789012',1,'{}','{"snapshot":{"name":"Reports"}}');
    INSERT INTO bots(id,user_id,slug,name,role,copy_of) VALUES
     ('a','person','one','Private','specialist','ready:12345678-1234-4123-8123-123456789012:'),
     ('b','person','two','Private','specialist','ready:12345678-1234-4123-8123-123456789012:a');
    UPDATE bots SET last_message_at=unixepoch()*1000 WHERE id='a';
    DELETE FROM bots WHERE id='a';`);
  const report = await adminAnalytics(db, 7);
  expect(report.topBots).toEqual([{ label: "Reports", count: 1 }]);
  expect(JSON.stringify(report)).not.toMatch(/Private|person/);
  d1.exec("DELETE FROM user WHERE id='person'");
  expect((await adminAnalytics(db, 7)).topBots).toEqual([]);
});
