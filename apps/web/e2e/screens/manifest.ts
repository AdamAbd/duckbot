import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, platform } from "node:os";
import { join } from "node:path";
import { openBrowser } from "../f1-browser";
import { GROUPS, filesOf, type FeatureGroup } from "./groups";
import { OUT } from "./output";
import { SAMPLE } from "./sample";

/** One entry of `manifest.json` for each feature group. */
export interface ManifestGroup {
  id: string;
  name: string;
  inCode: boolean;
  /** Why the group has no pictures, when `inCode` is false. */
  reason?: string;
  /** Where the pictures come from at each width. */
  source?: { 390: string; 1440: string };
  /** File name to SHA-256 of the picture. */
  files: Record<string, string>;
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

function browserVersion(): string {
  const browser = openBrowser(`screens-version-${process.pid}`);
  try {
    browser.open("about:blank");
    return /Chrome\/[\d.]+/.exec(browser.js<string>("navigator.userAgent"))?.[0] ?? "unknown";
  } finally {
    browser.close();
  }
}

export interface Manifest {
  commit: string;
  groups: ManifestGroup[];
}

/** A run of one file keeps the pictures of the other groups only when they show the same commit. */
function removeOldCommit(): void {
  const file = join(OUT, "manifest.json");
  if (!existsSync(file)) return;
  const old = JSON.parse(readFileSync(file, "utf8")) as Manifest;
  if (old.commit === git("rev-parse", "HEAD")) return;
  for (const { id } of GROUPS) rmSync(join(OUT, id), { recursive: true, force: true });
}

/** Vitest global setup: after the last picture, write `manifest.json` into the output folder. */
export default function setup() {
  removeOldCommit();
  return () => {
    const groups = GROUPS.map((group: FeatureGroup): ManifestGroup => {
      const { id, name } = group;
      if (group.missing) return { id, name, inCode: false, reason: group.missing, files: {} };
      const saved = filesOf(group).filter((file) => existsSync(join(OUT, file)));
      return {
        id,
        name,
        inCode: true,
        source: { 390: "web application in a narrow window", 1440: "web application" },
        files: Object.fromEntries(
          saved.map((file) => [
            file,
            createHash("sha256")
              .update(readFileSync(join(OUT, file)))
              .digest("hex"),
          ]),
        ),
      };
    });
    const manifest: Manifest & Record<string, unknown> = {
      commit: git("rev-parse", "HEAD"),
      uncommittedChanges: git("status", "--porcelain") !== "",
      takenAt: new Date().toISOString(),
      build: {
        application: "web, `vp dev --mode e2e`",
        browser: browserVersion(),
        system: `${platform()} ${arch()}`,
        node: process.version,
      },
      sampleData: SAMPLE,
      groups,
    };
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${groups.reduce((n, g) => n + Object.keys(g.files).length, 0)} pictures in ${OUT}`);
  };
}
