import type { Skill } from "@duckbot/domain";

type Source = Pick<Skill, "repo" | "path" | "commitSha"> & Partial<Pick<Skill, "source">>;
type Pin = Source & {
  usedCatalogId?: string;
};

/** Do not cache this decision. A stop can arrive during a Run or an installation. */
export async function skillStopReason(db: D1Database, pin: Source): Promise<string | null> {
  if (pin.source === "upload") return null;
  const unavailable = "Duck Bot cannot check the stop list. Try again later.";
  try {
    const row = await db
      .prepare(`SELECT reason FROM skill_stops WHERE repo=? AND path=? AND NOT EXISTS (
        SELECT 1 FROM skill_catalog c WHERE c.repo=skill_stops.repo AND c.path=skill_stops.path
          AND c.commit_sha=? AND c.safe_after_stop=1
      )`)
      .bind(pin.repo.toLowerCase(), pin.path, pin.commitSha)
      .first<{ reason: string }>();
    return row === null ? null : row.reason.trim() || unavailable;
  } catch {
    return unavailable;
  }
}

/** Keep the pins that supplied instructions to this Run. Never reuse a positive decision. */
export class SkillGuard {
  private readonly pins = new Map<string, Pin>();
  readonly catalogs = new Set<string>();
  used = false;

  recordUse(pin: Pin, catalogId: string | null) {
    this.used = true;
    if (catalogId) {
      this.catalogs.add(catalogId);
      this.remember({ ...pin, usedCatalogId: catalogId });
    }
  }

  private reason: string | null = null;

  constructor(
    private readonly db: D1Database,
    previous: Pin[] = [],
  ) {
    for (const pin of previous) this.remember(pin);
  }

  remember(pin: Pin) {
    if (pin.source === "upload") return;
    const key = JSON.stringify([pin.repo, pin.path, pin.commitSha]);
    // A script Approval can check the same version again without its catalog ID.
    if (!pin.usedCatalogId && this.pins.get(key)?.usedCatalogId) return;
    this.pins.set(key, pin);
  }

  snapshot() {
    return [...this.pins.values()];
  }

  async load(pin: Pin) {
    this.remember(pin);
    return !(await this.check());
  }

  async check(): Promise<string | null> {
    if (this.reason) return this.reason;
    for (const pin of this.pins.values()) {
      const reason = await skillStopReason(this.db, pin);
      if (reason) {
        this.reason = reason;
        break;
      }
    }
    return this.reason;
  }
}
