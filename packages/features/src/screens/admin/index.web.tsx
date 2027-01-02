import { AdminBack } from "./admin-back.web";
import { useAdminAnalytics, useAdminBots, useAdminSkills } from "@duckbot/data";
import { SKILL_CHECKS } from "@duckbot/domain";
import { AdminBots, isLiveBot } from "./bots.web";
import { AdminSkills } from "./skills.web";
import { Analytics } from "./analytics.web";
import { BrandMark, Button, ListCard, ListRow, useIsMobile } from "@duckbot/ui";
import { ArrowLeft, X, Blocks, BookOpen, Bot, Gauge, ShieldCheck, Users, ChartNoAxesColumn } from "lucide-react";
import { useDocumentTitle, type FeatureRoute } from "../../app/route-frame";
import { useNavigation } from "../../navigation";

const sections = [
  { label: "Overview", path: "/admin", group: "Analytics", icon: Gauge },
  { label: "Users", path: "/admin/users", group: "Analytics", icon: Users },
  { label: "Features", path: "/admin/features", group: "Analytics", icon: ChartNoAxesColumn },
  { label: "Health", path: "/admin/health", group: "Analytics", icon: ShieldCheck },
  { label: "Skills", path: "/admin/skills", group: "Catalog", icon: BookOpen },
  { label: "Bots", path: "/admin/bots", group: "Catalog", icon: Bot },
];
const row =
  "flex w-full items-center gap-2.5 rounded-full px-3 h-11 md:h-9 text-sm font-medium hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring";

function PhoneIndex() {
  const nav = useNavigation();
  const analytics = useAdminAnalytics(30).data;
  const skills = useAdminSkills().data;
  const bots = useAdminBots().data;
  const slow = analytics?.services.find((service) => service.state === "Slow");
  const missing = skills?.filter(
    (skill) => (skill.status === "live" || skill.status === "draft") && skill.checks.length < SKILL_CHECKS.length,
  ).length;
  const values: Record<string, string | undefined> = {
    Users: analytics?.total.toLocaleString("en-US"),
    Health: slow && slow.label + " is slow",
    Skills: missing ? missing + (missing === 1 ? " needs results" : " need results") : undefined,
    Bots: bots && bots.filter(isLiveBot).length + " live",
  };
  return (
    <nav
      aria-label="Admin"
      className="flex h-svh flex-col gap-5 overflow-y-auto bg-background px-4 pb-4 text-sm text-foreground"
    >
      <div>
        <div className="flex h-14 items-center">
          <Button
            variant="outline"
            size="icon"
            className="size-11"
            aria-label="Back to chats"
            onClick={() => nav.navigate("/")}
          >
            <X />
          </Button>
        </div>
        <h1 className="mt-2 text-2xl font-semibold">Admin</h1>
      </div>
      {["Analytics", "Catalog"].map((group) => (
        <section key={group}>
          <h2 className="mb-2 font-medium">{group}</h2>
          <ListCard className="bg-raised">
            {sections
              .filter((item) => item.group === group)
              .map(({ label, path, icon }) => {
                const Icon = label === "Features" ? Blocks : icon;
                return (
                  <ListRow
                    key={path}
                    className="min-h-[50px] [&_[data-slot=item-actions]]:gap-3 [&_[data-slot=item-actions]]:text-muted-foreground"
                    title={label}
                    media={<Icon size={16} aria-hidden />}
                    value={values[label]}
                    valueTone={label === "Health" || label === "Skills" ? "warning" : "muted"}
                    chevron
                    onSelect={() => nav.navigate(path === "/admin" ? "/admin?view=overview" : path)}
                  />
                );
              })}
          </ListCard>
        </section>
      ))}
    </nav>
  );
}

function AdminPage() {
  const nav = useNavigation();
  const narrow = useIsMobile();
  const current =
    sections.find(
      (item) =>
        item.path === (nav.pathname.startsWith("/admin/bots/") ? "/admin/bots" : nav.pathname.replace(/\/$/, "")),
    ) ?? sections[0]!;
  const index = narrow && current.path === "/admin" && nav.search["view"] !== "overview";
  useDocumentTitle(index ? "Admin" : current.label + " · Admin");
  if (index) return <PhoneIndex />;
  return (
    <div className="flex h-svh bg-sidebar text-sm text-sidebar-foreground">
      {!narrow ? (
        <nav aria-label="Admin" className="flex w-full shrink-0 flex-col gap-5 overflow-y-auto px-3 py-4 md:w-[300px]">
          <div className="flex items-center gap-2 px-1 pb-2 font-semibold">
            <BrandMark size={22} />
            Duck Bot <span className="font-normal text-muted-foreground">Admin</span>
          </div>
          {["Analytics", "Catalog"].map((group) => (
            <section key={group}>
              <h2 className="mb-2 px-2 text-xs font-medium text-muted-foreground">{group}</h2>
              <div className="grid gap-1">
                {sections
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <button
                      type="button"
                      key={item.path}
                      className={row + " aria-[current=page]:bg-card aria-[current=page]:shadow-xs"}
                      aria-current={current === item ? "page" : undefined}
                      onClick={() => nav.navigate(item.path)}
                    >
                      <item.icon size={16} aria-hidden />
                      {item.label}
                    </button>
                  ))}
              </div>
            </section>
          ))}
          <button type="button" className={row + " mt-auto shrink-0"} onClick={() => nav.navigate("/")}>
            <ArrowLeft size={16} aria-hidden />
            Back to chats
          </button>
        </nav>
      ) : null}
      <main className="min-w-0 flex-1 overflow-auto bg-background px-4 pb-4 text-foreground md:bg-card md:text-card-foreground md:my-2 md:mr-2 md:rounded-2xl md:border md:p-8 md:shadow-xs">
        {narrow && current.path !== "/admin/skills" ? <AdminBack /> : null}
        <div className="mx-auto max-w-[960px]">
          {current.path === "/admin/skills" ? (
            <AdminSkills />
          ) : current.path === "/admin/bots" ? (
            <AdminBots />
          ) : (
            <Analytics
              health={current.path === "/admin/health"}
              features={current.path === "/admin/features"}
              users={current.path === "/admin/users"}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export const adminRoutes: FeatureRoute[] = [
  ...sections,
  { path: "/admin/bots/$bot" },
  { path: "/admin/bots/$bot/test" },
].map(({ path }) => ({
  path,
  access: "owner",
  component: AdminPage,
}));
