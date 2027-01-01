import { APP_CATALOG, type RunOrigin } from "@duckbot/domain";
import type { RouteResponse } from "@duckbot/data";

type Report = RouteResponse<"adminAnalytics">;
type Summary = Report["previous"];

// Provisional defaults for NEW-13. The duration is in milliseconds.
const slowAfter = { Chat: 10_000, Routines: 60_000, Email: 60_000, Notifications: 5_000 };
type Service = Report["services"][number];

function serviceStates(samples: { service: string; duration: number }[]) {
  const labels = Object.keys(slowAfter) as Service["label"][];
  const severity = (s: Service) => (s.state === "Slow" ? s.duration! / slowAfter[s.label] : 0);
  return labels
    .map<Service>((label) => {
      const duration = samples.find((s) => s.service === label)?.duration ?? null;
      const state = duration === null ? "No data yet" : duration >= slowAfter[label] ? "Slow" : "Working";
      return { label, state, duration };
    })
    .sort((a, b) => severity(b) - severity(a));
}

// No User identifier leaves D1. Include the current UTC day and the preceding period of equal length.
const totals = `SELECT
 (SELECT COUNT(DISTINCT user_id) FROM admin_activity WHERE date BETWEEN ?1 AND ?2) AS active,
 (SELECT COUNT(*) FROM user WHERE created_at >= unixepoch(?1)*1000 AND created_at < unixepoch(?2,'+1 day')*1000) AS joined,
 COUNT(*) AS runs, COALESCE(SUM(failed),0) AS failed
 FROM admin_runs WHERE date BETWEEN ?1 AND ?2`;

const daily = `WITH RECURSIVE dates(date) AS (
 SELECT ?1 UNION ALL SELECT date(date,'+1 day') FROM dates WHERE date < ?2
), signups AS (
 SELECT date(created_at/1000,'unixepoch') AS date, count(*) AS joined FROM user
 WHERE created_at >= unixepoch(?1)*1000 GROUP BY 1
)
SELECT d.date,COALESCE(s.joined,0) AS joined,
 (SELECT COUNT(*) FROM admin_runs r WHERE r.date=d.date AND failed=1) AS failed,
 (SELECT COUNT(*) FROM admin_activity a WHERE a.date=d.date) AS active
 FROM dates d LEFT JOIN signups s ON s.date=d.date ORDER BY d.date`;

// The migration day can be partial. A cohort needs a complete first return week.
const coverage = "(SELECT date(applied_at) FROM d1_migrations WHERE name='0021_admin_activity.sql')";

// Group by Monday of the signup week. Week 1 covers days 7 through 13 after each signup.
// Only show intervals that have ended for every member of the cohort.
const returns = `WITH signups AS (
 SELECT id,date(created_at/1000,'unixepoch') AS joined,
 date(created_at/1000,'unixepoch','-6 days','weekday 1') AS cohort FROM user
 WHERE created_at >= unixepoch(?1)*1000 AND created_at < unixepoch(?2,'+1 day')*1000
), cohorts AS (
 SELECT cohort,COUNT(*) AS users,CAST((julianday(?2)-julianday(MAX(joined)))/7 AS INTEGER)-1 AS complete
 FROM signups GROUP BY cohort HAVING date(MIN(joined),'+7 days') > ${coverage}
), visits AS (
 SELECT s.cohort,CAST((julianday(a.date)-julianday(s.joined))/7 AS INTEGER) AS week,
 COUNT(DISTINCT s.id) AS visitors FROM signups s JOIN admin_activity a
 ON a.user_id=s.id AND a.date BETWEEN date(s.joined,'+7 days') AND date(s.joined,'+34 days')
 GROUP BY 1,2
)
SELECT c.cohort AS date,c.users,MIN(c.complete,4) AS complete,v.week,v.visitors
 FROM cohorts c LEFT JOIN visits v ON c.cohort=v.cohort AND v.week<=c.complete
 WHERE c.complete>0 ORDER BY c.cohort`;

const starts: Record<RunOrigin, string> = {
  user: "A message",
  routine: "A Routine",
  trigger: "A Trigger",
  heartbeat: "Heartbeat",
  dreaming: "Dreaming",
  delegation: "Another Bot",
  group: "A Group",
  channel: "A Channel",
  email: "An email",
};
const featureNames = [
  "Chat",
  "Apps",
  "Routines",
  "Skills",
  "Coding Agents",
  "Computers",
  "Email for Bots",
  "Shared Bots",
];
const featureCounts = `WITH uses AS (
 SELECT feature,user_id FROM admin_features WHERE date BETWEEN ?1 AND ?2
 UNION ALL SELECT CASE origin WHEN 'routine' THEN 'Routines' WHEN 'email' THEN 'Email for Bots' WHEN 'trigger' THEN 'Apps' END,user_id
 FROM admin_runs WHERE date BETWEEN ?1 AND ?2 AND origin IN ('routine','email','trigger')
) SELECT feature,count(DISTINCT user_id) AS count FROM uses
 WHERE EXISTS (SELECT 1 FROM admin_activity a WHERE a.user_id=uses.user_id AND a.date BETWEEN ?1 AND ?2)
 GROUP BY feature`;
// A new catalog version does not give a Skill a new User.
const mostAdded = `WITH first_add AS (
 SELECT v.repo,v.path,e.user_id,MIN(e.date) AS first_date
 FROM admin_skill_events e JOIN skill_catalog v ON e.catalog_id=v.id
 WHERE e.action='added' GROUP BY v.repo,v.path,e.user_id
)
 SELECT json_extract(c.metadata,'$.name') AS label,count(*) AS count
 FROM first_add f JOIN skill_catalog c ON c.repo=f.repo AND c.path=f.path
 WHERE c.status='live' AND f.first_date BETWEEN ? AND ?
 GROUP BY c.id ORDER BY count DESC,label LIMIT 5`;

export async function adminAnalytics(db: D1Database, period: 7 | 30 | 90, now = Date.now()): Promise<Report> {
  const date = (ago: number) => new Date(now - ago * 86400000).toISOString().slice(0, 10);
  const start = date(period - 1);
  const end = date(0);
  const results = await db.batch([
    db.prepare(totals).bind(start, end),
    db.prepare(totals).bind(date(2 * period - 1), date(period)),
    db.prepare(daily).bind(start, end),
    db.prepare(returns).bind(start, end),
    db
      .prepare(`SELECT ${coverage} AS activitySince,(SELECT COUNT(*) FROM user) AS total,COUNT(DISTINCT user_id) AS week
 FROM admin_activity WHERE date BETWEEN ? AND ?`)
      .bind(date(6), end),
    db.prepare(featureCounts).bind(start, end),
    db
      .prepare(
        "SELECT origin,count(*) AS count FROM admin_runs WHERE date BETWEEN ? AND ? GROUP BY origin ORDER BY count DESC,origin",
      )
      .bind(start, end),
    db.prepare("SELECT toolkit,count(*) AS count FROM admin_apps GROUP BY toolkit ORDER BY count DESC,toolkit LIMIT 4"),
    db.prepare(mostAdded).bind(start, end),
    db
      .prepare(`SELECT CASE reason
      WHEN 'model_rate_limit' THEN 'Model limit reached'
      WHEN 'app_sign_in' THEN 'App sign-in ended'
      WHEN 'agent_computer' THEN 'Computer unavailable'
      WHEN 'model_server' THEN 'Model server unavailable'
      WHEN 'model_key_missing' THEN 'Model key missing or refused'
      WHEN 'model_access' THEN 'Model access refused'
      WHEN 'model_stopped' THEN 'Model stopped'
      WHEN 'model_request' THEN 'Model request refused'
      WHEN 'model_error' THEN 'Model error'
      ELSE 'Other' END AS label, count(*) AS count FROM admin_runs
      WHERE failed=1 AND date BETWEEN ? AND ? GROUP BY 1 ORDER BY count DESC,label`)
      .bind(start, end),
    db
      .prepare("SELECT service,duration FROM admin_health WHERE measured_at BETWEEN ? AND ? AND duration>=0")
      .bind(now - 86400000, now),
    db
      .prepare(`WITH ranked AS (
      SELECT catalog_id,count(*) AS count FROM admin_bot_counts
      WHERE added BETWEEN ? AND ? GROUP BY catalog_id
    )
    SELECT json_extract(b.publication,'$.snapshot.name') AS label,r.count
    FROM ranked r JOIN ready_bots b ON b.id=r.catalog_id
    WHERE b.version=(SELECT max(version) FROM ready_bots WHERE id=r.catalog_id AND publication IS NOT NULL)
    ORDER BY r.count DESC,label LIMIT 5`)
      .bind(start, end),
  ]);
  const current = results[0]!.results[0] as Summary;
  const previous = results[1]!.results[0] as Summary;
  const days = results[2]!.results as Report["days"];
  const rows = results[3]!.results as {
    date: string;
    users: number;
    complete: number;
    week: number | null;
    visitors: number | null;
  }[];
  const { total, week, activitySince } = results[4]!.results[0] as {
    total: number;
    week: number;
    activitySince: string;
  };
  if (!activitySince) throw new Error("Missing activity migration date");
  const cohorts = new Map<string, Report["cohorts"][number]>();
  for (const row of rows) {
    const group = cohorts.get(row.date) ?? {
      date: row.date,
      users: row.users,
      weeks: Array<number>(row.complete).fill(0),
    };
    if (row.week && row.visitors) group.weeks[row.week - 1] = (100 * row.visitors) / row.users;
    cohorts.set(row.date, group);
  }
  const features = results[5]!.results as { feature: string; count: number }[];
  const origins = results[6]!.results as { origin: RunOrigin | null; count: number }[];
  const connected = results[7]!.results as { toolkit: string; count: number }[];
  return {
    ...current,
    services: serviceStates(results[10]!.results as { service: string; duration: number }[]),
    reasons: results[9]!.results as Report["reasons"],
    features: featureNames
      .map((label) => ({ label, count: features.find((row) => row.feature === label)?.count ?? 0 }))
      .sort((a, b) => b.count - a.count),
    starts: origins.map((row) => ({
      label: row.origin ? starts[row.origin] : "Unknown",
      count: row.count,
    })),
    apps: connected.flatMap((row) => {
      const app = APP_CATALOG.find((item) => item.toolkit === row.toolkit);
      return app ? [{ label: app.name, count: row.count }] : [];
    }),
    topBots: results[11]!.results as Report["topBots"],
    topSkills: results[8]!.results as Report["topSkills"],
    previous,
    activitySince,
    updatedAt: new Date(now).toISOString(),
    total,
    week,
    today: days.at(-1)!.active,
    days,
    cohorts: [...cohorts.values()],
  };
}
