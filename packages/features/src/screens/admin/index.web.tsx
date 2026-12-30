import { AdminSkills } from "./skills.web";
import { Analytics } from "./analytics.web";
import { BrandMark, useIsMobile } from "@duckbot/ui";
import { ArrowLeft, BookOpen, Bot, Gauge, ShieldCheck, Users, ChartNoAxesColumn } from "lucide-react";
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

function AdminPage() {
  const nav = useNavigation();
  const narrow = useIsMobile();
  const current = sections.find((item) => item.path === nav.pathname.replace(/\/$/, "")) ?? sections[0]!;
  const index = narrow && current.path === "/admin" && nav.search["view"] !== "overview";
  useDocumentTitle(index ? "Admin" : current.label + " · Admin");
  return (
    <div className="flex h-svh bg-sidebar text-sm text-sidebar-foreground">
      {!narrow || index ? (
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
                      aria-current={!index && current === item ? "page" : undefined}
                      onClick={() =>
                        nav.navigate(narrow && item.path === "/admin" ? "/admin?view=overview" : item.path)
                      }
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
      {!index ? (
        <main className="min-w-0 flex-1 overflow-auto bg-card px-5 py-4 text-card-foreground md:my-2 md:mr-2 md:rounded-2xl md:border md:p-8 md:shadow-xs">
          {narrow ? (
            <button type="button" className={row} onClick={() => nav.navigate("/admin")}>
              <ArrowLeft size={16} aria-hidden />
              Admin
            </button>
          ) : null}
          <div className="mx-auto max-w-[960px]">
            {current.path === "/admin/skills" ? (
              <AdminSkills />
            ) : current.group === "Analytics" ? (
              <Analytics
                health={current.path === "/admin/health"}
                features={current.path === "/admin/features"}
                users={current.path === "/admin/users"}
              />
            ) : (
              <>
                <h1 className="text-2xl font-semibold">{current.label}</h1>
                <p className="mt-1 text-muted-foreground">
                  {current.group === "Analytics" ? "No data yet." : "No published " + current.label + " yet."}
                </p>
              </>
            )}
          </div>
        </main>
      ) : null}
    </div>
  );
}

export const adminRoutes: FeatureRoute[] = sections.map(({ path }) => ({
  path,
  access: "owner",
  component: AdminPage,
}));
