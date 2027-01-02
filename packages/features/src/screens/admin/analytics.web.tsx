import { useAdminAnalytics, usePlatform, type RouteResponse } from "@duckbot/data";
import { Button, Skeleton } from "@duckbot/ui";
import { ChevronRight, TriangleAlert, Users } from "lucide-react";
import { useState } from "react";
import { useNavigation } from "../../navigation";

type Report = RouteResponse<"adminAnalytics">;
const periods = [7, 30, 90] as const;
const card = "rounded-xl border p-4 shadow-xs max-md:bg-raised";
const grid = "grid grid-cols-2 gap-3 xl:grid-cols-4";
const number = (n: number) => n.toLocaleString("en-US");
const percent = (n: number, total: number) => (total ? Number(((n * 100) / total).toFixed(1)) + "%" : "—");
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function Stats({ data, users }: { data: Report; users: boolean }) {
  const { active, joined, total, week, today, runs, failed, previous, cohorts } = data;
  const eligible = cohorts.reduce((sum, c) => sum + c.users, 0);
  const returned = cohorts.reduce((sum, c) => sum + (c.weeks[0] ?? 0) * c.users, 0);
  const change = (value: number, before: number) =>
    before === 0
      ? "Previously 0"
      : value === before
        ? "No change"
        : percent(Math.abs(value - before), before) + (value > before ? " more" : " less") + " than before";
  const days = data.days.length;
  const previousStart = new Date(Date.parse(data.days[0]!.date) - days * 86400000).toISOString().slice(0, 10);
  const comparable = data.activitySince < previousStart;
  const since = "Since " + shortDate(data.activitySince);
  const comparison = data.activitySince >= data.days[0]!.date ? since : "No full comparison yet";
  const items = users
    ? [
        ["All Users", number(total), number(joined) + " joined in " + days + " days"],
        [
          "Active this week",
          number(week),
          data.activitySince >= data.days[Math.max(0, days - 7)]!.date ? since : percent(week, total) + " of all Users",
        ],
        ["Active today", number(today), percent(today, total) + " of all Users"],
        [
          "Came back after a week",
          eligible ? Math.round(returned / eligible) + "%" : "—",
          eligible ? "Week 1" : "No full week yet",
        ],
      ]
    : [
        [
          <span key="active">
            Active Users<span className="max-md:sr-only">, {days} days</span>
          </span>,
          number(active),
          comparable ? change(active, previous.active) : comparison,
        ],
        ["New Users", number(joined), change(joined, previous.joined)],
        ["Runs", number(runs), comparable ? change(runs, previous.runs) : comparison],
        [
          "Failed Runs",
          percent(failed, runs),
          number(failed) +
            " failed" +
            (comparable && previous.runs ? " · Was " + percent(previous.failed, previous.runs) : ""),
        ],
      ];
  return (
    <dl className={grid}>
      {items.map(([label, value, note]) => (
        <div key={typeof label === "string" ? label : "active"} className={card + " max-md:py-3.5"}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="my-1 max-md:my-0.5 text-2xl font-semibold">{value}</dd>
          <dd className="text-xs text-muted-foreground">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Chart({ data, users, health = false }: { data: Report; users: boolean; health?: boolean }) {
  const nav = useNavigation();
  const days = users ? data.days : data.days.filter((day) => day.date >= data.activitySince);
  const values = days.map((day) => (health ? day.failed : users ? day.joined : day.active));
  const high = Math.max(0, ...values);
  const peak = health && high > 0 ? values.indexOf(high) : -1;
  // Leave room above the tallest bar for a label at the normal text size.
  const max = Math.max(3, Math.ceil((high * (health ? 1.2 : 1)) / 3) * 3);
  const labels = days.length <= 4 ? days : [0, 1, 2, 3].map((n) => days[Math.round((n * (days.length - 1)) / 3)]!);
  const bars = health || users || days.length === 1;
  const title = health ? "Failed Runs each day" : users ? "New Users each day" : "Active Users each day";
  const points = bars
    ? ""
    : values.map((v, i) => (1000 * i) / (values.length - 1) + "," + (150 - (150 * v) / max)).join(" ");
  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h2 className="font-medium">{title}</h2>
        {!users && !health ? (
          <button
            type="button"
            className="flex items-center gap-2 text-muted-foreground hover:text-foreground"
            onClick={() => nav.navigate("/admin/users")}
          >
            Users <ChevronRight size={16} aria-hidden />
          </button>
        ) : null}
      </div>
      {health ? (
        <p className="text-muted-foreground">
          {number(data.failed)} of {number(data.runs)} Runs failed
        </p>
      ) : null}
      <div className="mt-3 max-md:mt-1 flex gap-3 text-xs text-muted-foreground">
        <div className={"flex h-[166px] flex-col justify-between" + (!health ? " max-md:h-32" : "")}>
          {[3, 2, 1, 0].map((n) => (
            <span key={n}>{number((n * max) / 3)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 pt-2">
          <svg
            viewBox="0 0 1000 150"
            preserveAspectRatio="none"
            role="img"
            aria-label={title}
            className={"h-[150px] w-full text-foreground" + (!health ? " max-md:h-28" : "")}
          >
            {[0, 50, 100, 150].map((y) => (
              <line key={y} x1="0" x2="1000" y1={y} y2={y} stroke="currentColor" opacity=".1" />
            ))}
            {!bars ? (
              <>
                <polygon points={"0,150 " + points + " 1000,150"} fill="currentColor" opacity=".06" />
                <polyline
                  points={points}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : null}
            {days.map((day, i) => {
              const w = 1000 / values.length;
              const height = bars ? (150 * values[i]!) / max : 150;
              return (
                <rect
                  key={day.date}
                  x={days.length === 1 ? 480 : (i + 0.1) * w}
                  y={150 - height}
                  width={days.length === 1 ? 40 : 0.8 * w}
                  height={height}
                  rx={3}
                  fill="currentColor"
                  className={i === peak ? "text-orange-700 dark:text-orange-400" : undefined}
                  opacity={i === peak ? 1 : bars ? 0.5 : 0}
                >
                  <title>{shortDate(day.date) + " · " + number(values[i]!)}</title>
                </rect>
              );
            })}
          </svg>
          {peak >= 0 ? (
            <span
              role="img"
              aria-label={
                "Peak · " +
                shortDate(days[peak]!.date) +
                " · " +
                number(high) +
                (high === 1 ? " failed Run" : " failed Runs")
              }
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full bg-card px-1 font-medium text-orange-700 dark:text-orange-400"
              style={{
                left: "clamp(2rem, " + (100 * (peak + 0.5)) / values.length + "%, 100% - 2rem)",
                top: 6 + 150 * (1 - high / max),
              }}
            >
              {number(high)}
            </span>
          ) : null}
          <div className={days.length === 1 ? "mt-2 flex justify-center" : "mt-2 flex justify-between"}>
            {labels.map(({ date }) => (
              <span key={date}>{shortDate(date)}</span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {days.map((day, i) => (
            <tr key={day.date}>
              <th>{day.date}</th>
              <td>{values[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Returns({ cohorts }: { cohorts: Report["cohorts"] }) {
  return (
    <section className={card}>
      <h2 className="font-medium">Who comes back</h2>
      <p className="text-muted-foreground">Users who were active again, by the week they joined</p>
      {cohorts.length ? (
        <div className="overflow-auto">
          <table className="mt-2 w-full min-w-[460px] table-fixed border-separate border-spacing-x-1 border-spacing-y-2 text-center">
            <thead className="text-xs text-muted-foreground">
              <tr>
                {["Joined", "Users", "Week 1", "Week 2", "Week 3", "Week 4"].map((label) => (
                  <th key={label} className="py-1 text-xs font-normal first:text-left">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohorts.map((group) => (
                <tr key={group.date}>
                  <th className="text-left font-normal">{shortDate(group.date)}</th>
                  <td>{number(group.users)}</td>
                  {group.weeks.map((rate, index) => (
                    <td key={group.date + "-" + index} className="relative py-2">
                      <span
                        aria-hidden
                        className="absolute inset-0 rounded-md bg-foreground"
                        style={{ opacity: 0.04 + rate / 500 }}
                      />
                      {Math.round(rate)}%
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-6 text-muted-foreground">No full return week in this period.</p>
      )}
    </section>
  );
}

function Loading({ users }: { users: boolean }) {
  return (
    <div aria-hidden className="space-y-5 md:space-y-6">
      <div className={grid}>
        {["a", "b", "c", "d"].map((key) => (
          <div key={key} className={card + " space-y-3"}>
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        ))}
      </div>
      <div className={card}>
        <Skeleton className="mb-3 h-3 w-36" />
        <Skeleton className="h-[150px]" />
      </div>
      {users ? <Skeleton className="h-44" /> : null}
    </div>
  );
}

function Ranking({
  title,
  note,
  rows,
  total,
}: {
  title: string;
  note: string;
  rows: Report["features"];
  total?: number;
}) {
  const max = rows[0]?.count || 1;
  return (
    <section className={card}>
      <h2 className="font-medium">{title}</h2>
      <p className="mb-3 text-muted-foreground">{note}</p>
      {rows.length ? (
        <dl className="grid gap-3">
          {rows.map(({ label, count }, index) => (
            <div key={label + index} className="grid grid-cols-[min(46%,11.5rem)_1fr_3.5rem] items-center gap-2">
              <dt className="wrap-anywhere">{label}</dt>
              <dd className="contents">
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-foreground/70"
                    style={{ width: (100 * count) / max + "%" }}
                  />
                </span>
                <span className="text-right tabular-nums text-muted-foreground" title={number(count)}>
                  {total ? percent(count, total) : number(count)}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      ) : total === 0 ? null : (
        <p className="text-muted-foreground">No numbers yet</p>
      )}
    </section>
  );
}

function Problem({ data, health }: { data: Report; health: boolean }) {
  const nav = useNavigation();
  const platform = usePlatform();
  const problem = data.services?.find((s) => s.state === "Slow");
  if (!health && !problem) return null;
  const seconds = (problem?.duration ?? 0) / 1000;
  const delay =
    seconds >= 60 && seconds % 60 === 0
      ? seconds / 60 + (seconds === 60 ? " minute" : " minutes")
      : number(seconds) + " seconds";
  const logs = (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        void platform.openExternal("https://dash.cloudflare.com/?to=/:account/workers-and-pages/observability")
      }
    >
      Open logs
    </Button>
  );
  if (!problem) return <div className="flex justify-end">{logs}</div>;
  return (
    <div className={card + " flex flex-wrap items-center gap-3"}>
      <TriangleAlert size={16} className="text-orange-600" />
      <div className="mr-auto">
        <p className="font-medium text-orange-700 dark:text-orange-400">{problem.label} is slow</p>
        <p className="text-muted-foreground">Last delay · {delay}</p>
      </div>
      {health ? (
        logs
      ) : (
        <Button size="sm" variant="outline" onClick={() => nav.navigate("/admin/health")}>
          Open
        </Button>
      )}
    </div>
  );
}

function Services({ services }: { services: Report["services"] }) {
  return (
    <section className={card}>
      <h2 className="mb-3 font-medium">Services</h2>
      <dl className="grid gap-3">
        {services.map(({ label, state, duration }) => (
          <div key={label} className="flex flex-wrap items-center justify-between gap-1">
            <dt>{label}</dt>
            <dd className="flex items-center gap-2">
              {duration !== null ? (
                <span className="text-xs text-muted-foreground">{number(duration / 1000)} s</span>
              ) : null}
              <span
                aria-hidden
                className={
                  "size-2 rounded-full " +
                  (state === "Slow" ? "bg-orange-600" : state === "Working" ? "bg-green-500" : "bg-muted-foreground")
                }
              />
              {state}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Analytics({ users, features, health }: { users: boolean; features: boolean; health: boolean }) {
  const [period, setPeriod] = useState<(typeof periods)[number]>(30);
  const query = useAdminAnalytics(period);
  const data = query.data;
  const nav = useNavigation();
  return (
    <div className="space-y-5 md:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 max-md:flex-col max-md:items-start max-md:gap-5">
        <div>
          <h1 className="text-2xl font-semibold">
            {health ? "Health" : features ? "Features" : users ? "Users" : "Overview"}
          </h1>
          {query.isPending ? (
            <p role="status" className="mt-1 text-muted-foreground max-md:sr-only">
              Loading the numbers
            </p>
          ) : data ? (
            <p className="mt-1 text-muted-foreground max-md:sr-only">
              {!data.total ? "No Users yet · " : ""}Updated{" "}
              {new Date(data.updatedAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZone: "UTC",
              })}{" "}
              UTC
            </p>
          ) : null}
        </div>
        <div
          role="group"
          aria-label="Period"
          className="flex rounded-full bg-muted p-0.5 shadow-inner max-md:bg-track max-md:p-[3px]"
        >
          {periods.map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={period === n}
              className="rounded-full px-3 py-1.5 max-md:py-[5px] max-md:px-[13px] font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs"
              onClick={() => setPeriod(n)}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      {query.isPending ? (
        <Loading users={users} />
      ) : query.isError || !data ? (
        <div className="flex min-h-[440px] flex-col items-center justify-center gap-1 text-center">
          <TriangleAlert size={16} className="mb-2 text-orange-600" />
          <p role="alert" className="font-medium">
            Can’t load the numbers
          </p>
          <p className="mb-3 text-muted-foreground">Skills and Bots still work.</p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : data.total === 0 ? (
        <div className="flex min-h-[440px] flex-col items-center justify-center gap-1 text-center">
          <Users size={16} className="mb-2 text-muted-foreground" />
          <p className="font-medium">No numbers yet</p>
          <p className="mb-3 text-muted-foreground">They appear after the first User joins.</p>
          <Button size="sm" variant="outline" onClick={() => nav.navigate("/admin/skills")}>
            Skills
          </Button>
        </div>
      ) : (
        <>
          {!features && !users ? <Problem data={data} health={health} /> : null}
          {health ? (
            <>
              <Chart users={false} data={data} health />
              <div className="grid gap-3 lg:grid-cols-2">
                <Ranking
                  title="Why Runs failed"
                  note={data.failed ? "Share of failed Runs" : "No failed Runs"}
                  rows={data.reasons}
                  total={data.failed}
                />
                <Services services={data.services} />
              </div>
            </>
          ) : features ? (
            <>
              <Ranking
                title="Users who used it"
                note={"Out of " + number(data.active) + (data.active === 1 ? " active User" : " active Users")}
                rows={data.features}
              />
              <div className="grid gap-3 lg:grid-cols-2">
                <Ranking
                  title="What starts a Run"
                  note={number(data.runs) + (data.runs === 1 ? " Run" : " Runs")}
                  rows={data.starts}
                  total={data.runs}
                />
                <Ranking title="Most connected Apps" note="Users with the App now" rows={data.apps} />
              </div>
            </>
          ) : (
            <>
              <Stats users={users} data={data} />
              <Chart users={users} data={data} />
              {users ? (
                <Returns cohorts={data.cohorts} />
              ) : data.topSkills?.length || data.topBots?.length ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  {data.topBots?.length ? (
                    <Ranking title="Most added Bots" note="Users who added each Bot" rows={data.topBots} />
                  ) : null}
                  {data.topSkills?.length ? (
                    <Ranking title="Most added Skills" note="Users who added each Skill" rows={data.topSkills} />
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
