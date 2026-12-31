import { crc32, zipLayout } from "../../../packages/harness/src/data-download/zip";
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
  const servers = await startM3Servers({ webPort: 3696, emulatePort: 4696, fakePort: 4697, instaboxPort: 4698 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(() => {
  studio?.close();
});

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "reviews and installs a local Skill from a folder and a ZIP at %i px",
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
      await until(surface, 'document.body.innerText.includes("Upload files")');
      await surface.js(
        `[...document.querySelectorAll("button")].find(b=>b.innerText.includes("Upload files")).click()`,
      );
      await until(surface, 'document.body.innerText.includes("Choose file")');
      await capture("upload");
      const manifest = "---\nname: local-report\ndescription: Write a short report.\n---\nWrite five lines.";
      const bytes = Buffer.from(manifest);
      const zip = zipLayout([{ path: "SKILL.md", crc: crc32(bytes), size: bytes.length }], new Date());
      const archive = Buffer.concat(zip.slices(0, zip.size).map((s) => ("bytes" in s ? s.bytes : bytes))).toString(
        "base64",
      );
      const choose = async (folder: boolean, valid = true) => {
        const files = folder
          ? [
              [valid ? "SKILL.md" : "notes.md", bytes.toString("base64")],
              ["scripts/run.sh", btoa("# inert")],
            ]
          : [["local.zip", archive]];
        await surface.js(`(()=>{
         const input=document.querySelector('input[aria-label="Skill ${folder ? "folder" : "archive"}"]');
         const dt=new DataTransfer();
         for(const [name,data] of ${JSON.stringify(files)}){
          const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name);
          if(${folder}) Object.defineProperty(file,"webkitRelativePath",{value:"local/"+name});
          dt.items.add(file);
         }
         input.files=dt.files;
         input.dispatchEvent(new Event("change",{bubbles:true}));
         return true;
        })()`);
      };
      await choose(true, false);
      await until(surface, 'document.body.innerText.includes("No SKILL.md")');
      await until(
        surface,
        'document.querySelector("[role=alert]")?.innerText.includes("Add a SKILL.md file with the steps")',
      );
      expect(await api.listSkills()).toEqual([]);
      await capture("missing");
      for (const folder of [true, false]) {
        if (!folder) {
          await surface.go("/chat/" + COS + "?settings=skills&add=upload");
          await until(surface, 'document.body.innerText.includes("Choose file")');
        }
        await choose(folder);
        await until(surface, 'document.body.innerText.includes("Read the files before")');
        await capture(folder ? "folder" : "zip");
        expect(await api.listSkills()).toHaveLength(0);
        await click("Install");
        await poll(async () => (await api.listSkills()).length === 1);
        const [skill] = await api.listSkills();
        expect(skill).toMatchObject({ source: "upload", slug: "local-report" });
        expect(skill!.files.map((f) => f.path)).toEqual(folder ? ["SKILL.md", "scripts/run.sh"] : ["SKILL.md"]);
        await until(surface, '!!document.querySelector("[data-testid=skill-local-report]")');
        expect(await surface.js('document.body.innerText.includes("Added by you")')).toBe(true);
        await capture(folder ? "installed-folder" : "installed-zip");
        if (folder && out) {
          await surface.go("/chat/" + COS + "?settings=skills&q=github.com%2Facme%2Fskills%2Ftree%2Fmain");
          await click("Find Skills");
          await until(surface, `!!document.querySelector("button[aria-label^='Review skills/']")`);
          if (width === 390) {
            expect(await surface.js('document.querySelector("[data-testid=settings] h2")?.textContent')).toBe(
              "acme/skills",
            );
            expect(await surface.js('document.body.innerText.includes("Skills in acme/skills")')).toBe(false);
          } else await until(surface, 'document.body.innerText.includes("Skills in acme/skills")');
          await capture("repository-search");
        }
        await api.removeSkill("local-report");
      }
    } finally {
      await surface.close();
    }
  },
);
