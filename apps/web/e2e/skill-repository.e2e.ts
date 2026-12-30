import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["SKILLS_SHOTS"];
const app = process.env["SKILLS_DESKTOP_APP"];
let studio: Studio;
beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3693, emulatePort: 4693, fakePort: 4694, instaboxPort: 4695 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(() => {
  studio?.close();
});

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "reviews one Skill from a repository at %i px",
  async (width) => {
    const { api } = studio;
    const size = { width, height: 900 };
    const origin = studio.servers.webUrl;
    const surface = app ? await openDesktopWindow(app, origin, size) : await openChrome(origin, size);
    const capture = async (name: string) => {
      expect(await surface.js("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
      if (out) {
        await new Promise((r) => setTimeout(r, 400));
        writeFileSync(join(out, name + "-" + width + ".png"), Buffer.from(await surface.screenshot(), "base64"));
      }
    };
    const click = async (label: string) => {
      const button = `[...document.querySelectorAll("button")].find(b=>!b.disabled && (b.getAttribute("aria-label") || b.innerText.trim())===${JSON.stringify(label)})`;
      await until(surface, `!!${button}`, 10000);
      await surface.js(`(${button}.scrollIntoView({block:"center"}),${button}.click(),true)`);
    };
    try {
      await surface.signOut();
      await until(surface, '!!document.querySelector("input[type=password]")');
      await surface.type("input[type=email]", SAMPLE.email);
      await surface.type("input[type=password]", PASSWORD);
      await surface.enter();
      await until(surface, "!!document.querySelector('[contenteditable=true]')");
      await surface.go("/chat/" + COS + "?settings=skills&add=skill");
      const field = 'input[aria-label="GitHub link"]';
      await until(surface, `!!document.querySelector('${field}')`);
      await surface.type(field, "github.com/acme/skills/tree/main");
      await click("Find Skills");
      await until(surface, 'document.body.innerText.includes("Skills in acme/skills")');
      expect(await surface.js(`document.querySelectorAll("button[aria-label^='Review skills/']").length`)).toBe(3);
      await capture("repository");
      await click("Review skills/weekly-review");
      await until(surface, 'document.body.innerText.includes("Run code")');
      await capture("review");
      expect(await api.listSkills()).toHaveLength(0);
      await click("Install");
      await poll(async () => (await api.listSkills()).length === 1);
      const [skill] = await api.listSkills();
      expect(skill).toMatchObject({
        repo: "acme/skills",
        path: "skills/weekly-review",
        ref: "main",
        commitSha: "0123456789abcdef0123456789abcdef01234567",
      });
      expect(skill!.files.map((f) => f.path)).toEqual(["SKILL.md", "scripts/collect.sh"]);
      await until(surface, '!!document.querySelector("[data-testid=skill-weekly-review]")');
      await capture("installed");
      await api.removeSkill("weekly-review");
    } finally {
      await surface.close();
    }
  },
);
