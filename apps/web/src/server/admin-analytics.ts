import type { RouteResponse } from "@duckbot/data";

type Report = RouteResponse<"adminAnalytics">;
type Summary = Report["previous"];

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
  return {
    ...current,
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
