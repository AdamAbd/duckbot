import { z } from "zod";

export const SKILL_TOPICS = [
  "Official",
  "Writing",
  "Design",
  "Code",
  "Files",
  "Marketing",
  "Video",
  "Data",
  "Meetings",
  "Websites",
  "Mobile apps",
  "Databases",
] as const;
export const SKILL_CHECKS = ["Gen Agent Trust Hub", "Socket", "Snyk"] as const;

const count = z.number().int().nonnegative();
const day = z.iso.date();
const verdict = z.object({
  name: z.enum(SKILL_CHECKS),
  result: z.enum(["pass", "warn", "fail"]),
  reason: z.string().trim().max(240).optional(),
});
export const CatalogCheck = verdict.extend({ date: day });
export type CatalogCheck = z.infer<typeof CatalogCheck>;

const fields = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(320),
  topic: z.enum(SKILL_TOPICS),
  rank: z.number().int().positive(),
  installs: count,
  stars: count.nullable(),
});
export const CatalogSkill = fields.extend({
  id: z.string(),
  repo: z.string(),
  path: z.string(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  slug: z.string(),
  publisher: z.string(),
  installsAt: day,
  starsAt: day.nullable(),
  checks: z.array(CatalogCheck),
});
export type CatalogSkill = z.infer<typeof CatalogSkill>;

const version = z.object({ id: z.string(), revision: count });
export const InstallSource = z.strictObject({ counted: z.boolean() });
export const AdminSkill = CatalogSkill.extend({
  ...version.shape,
  status: z.enum(["draft", "live", "off", "stopped"]),
  stopReason: z.string().trim().min(1).max(240).optional(),
  counts: z
    .object({
      added: count,
      used: count,
      removed: count,
      failed: count,
      runs: count,
      addedWeek: count,
      removedWeek: count,
      runsWeek: count,
      failedWeek: count,
      previousRuns: count,
      previousFailed: count,
      counted: z.boolean(),
    })
    .optional(),
  fileCount: count,
  bytes: count,
  actions: z.array(z.string()),
});
export type AdminSkill = z.infer<typeof AdminSkill>;

export const CatalogEdit = fields.extend({
  checks: z
    .array(verdict)
    .max(SKILL_CHECKS.length)
    .refine((rows) => new Set(rows.map((row) => row.name)).size === rows.length),
});
export type CatalogEdit = z.infer<typeof CatalogEdit>;
export const CatalogChange = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    path: z.string().max(200),
    commitSha: CatalogSkill.shape.commitSha,
  }),
  version.extend({ action: z.literal("save"), fields: CatalogEdit }),
  version.extend({ action: z.literal("publish") }),
  version.extend({ action: z.literal("hide") }),
  version.extend({ action: z.literal("stop"), reason: AdminSkill.shape.stopReason.unwrap() }),
]);
export type CatalogChange = z.infer<typeof CatalogChange>;

export const SkillComparison = z.object({
  commitSha: CatalogSkill.shape.commitSha,
  files: z.array(
    z.object({
      path: z.string(),
      kind: z.enum(["added", "changed", "removed"]),
      chunks: z.array(z.object({ added: z.boolean(), text: z.string() })).nullable(),
    }),
  ),
});
export type SkillComparison = z.infer<typeof SkillComparison>;
