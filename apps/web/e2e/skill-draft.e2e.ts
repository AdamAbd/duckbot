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
  const servers = await startM3Servers({
    webPort: 3699,
    emulatePort: 4710,
    fakePort: 4711,
    instaboxPort: 4712,
    emulate: true,
  });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  const model = { vendor: "openai", model: "gpt-x" } as const;
  await studio.api.setModelSlots({ main: { model, effort: "medium" }, background: null, backup: null });
  const text = JSON.stringify({
    files: [
      {
        path: "SKILL.md",
        content: "---\nname: weekly-brief\ndescription: Summarize the week.\n---\nList three highlights.",
      },
      { path: "scripts/example.sh", content: "# inert" },
    ],
  });
  const unsafe = JSON.stringify({ files: [{ path: "SKILL.md", content: "sample-openai-key-0001" }] });
  const response = await fetch(servers.emulateUrl + "/_ai/rules", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      rules: [
        { id: "unsafe", match: { textContains: "unsafe fixture" }, reply: [{ type: "text", text: unsafe }] },
        { id: "weekly", match: { textContains: "weekly brief" }, reply: [{ type: "text", text }] },
      ],
    }),
  });
  expect(response.ok, await response.text()).toBe(true);
  await expect(studio.api.reviewSkill({ source: "bot", bot: COS, task: "unsafe fixture" })).rejects.toMatchObject({
    status: 400,
  });
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(() => {
  studio?.close();
});

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "reviews a Skill from the Chief of Staff before installation at %i px",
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
      await until(surface, 'document.body.innerText.includes("Make with a Bot")');
      await capture("add");
      await surface.js(
        `[...document.querySelectorAll("button")].find(b=>b.innerText.includes("Make with a Bot")).click()`,
      );
      const field = 'input[aria-label="Describe the task"]';
      await until(surface, `!!document.querySelector('${field}')`);
      await surface.type(field, "Write a weekly brief");
      await capture("chat");
      await click("Send task");
      await until(surface, 'document.body.innerText.includes("Read the files before")', 20000);
      expect(await surface.js('document.body.innerText.includes("Made by Chief of Staff")')).toBe(true);
      await capture("review");
      expect(await api.listSkills()).toHaveLength(0);
      await click("Install");
      await poll(async () => (await api.listSkills()).length === 1);
      const [skill] = await api.listSkills();
      expect(skill).toMatchObject({ source: "upload", slug: "weekly-brief" });
      expect(skill!.files.map((file) => file.path)).toEqual(["SKILL.md", "scripts/example.sh"]);
      await until(surface, '!!document.querySelector("[data-testid=skill-weekly-brief]")');
      expect(await surface.js('document.body.innerText.includes("Made by Chief of Staff")')).toBe(true);
      await capture("installed");
      await api.removeSkill("weekly-brief");
    } finally {
      await surface.close();
    }
  },
);
