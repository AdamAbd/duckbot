import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { openDesktopWindow, openChrome, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";
import { changeD1, startServers } from "./servers";

const commitSha = "0123456789abcdef0123456789abcdef01234567";
const source = { source: "github" as const, repo: "acme/skills", path: "skills/weekly-review" };
const date = "2026-12-25";

it("reviews a published Skill and checks its exact version again at install", async () => {
  const servers = await startServers({ webPort: 3783, emulatePort: 4784, fakePort: 4785 });
  const studio = new Studio(servers, []);
  const { api } = studio;
  const app = process.env["SKILLS_DESKTOP_APP"];
  const out = process.env["SKILLS_SHOTS"];
  let surface: SurfaceDriver | undefined;
  try {
    await studio.signUp();
    await studio.seedBots();
    const save = (result: "warn" | "fail") => {
      const metadata = {
        slug: "weekly-review",
        name: "Weekly Review",
        description: "Summarize the week.",
        publisher: "acme",
        topic: "Writing",
        rank: 1,
        installs: 240,
        stars: 16,
        installsAt: date,
        starsAt: date,
        fileCount: 2,
        bytes: 240,
        actions: ["execute"],
        checks: [{ name: "Socket", result, date, reason: "Reads outside the folder." }],
      };
      changeD1(
        servers.stateDir,
        "INSERT OR REPLACE INTO skill_catalog (id,repo,path,commit_sha,status,revision,metadata) VALUES ('catalog-test',?,?,?,?,1,?)",
        source.repo,
        source.path,
        commitSha,
        result === "fail" ? "off" : "live",
        JSON.stringify(metadata),
      );
    };
    save("warn");
    const stale = await api.reviewSkill(source);
    expect(stale.checks).toMatchObject([{ result: "warn" }]);
    save("fail");
    await expect(api.installSkill({ reviewId: stale.reviewId })).rejects.toMatchObject({ status: 400 });
    expect(await api.listSkills()).toEqual([]);
    expect(await api.call("skillCatalog")).toEqual([]);
    const blocked = await api.reviewSkill(source);
    expect(blocked.checks).toMatchObject([{ result: "fail" }]);
    await expect(api.installSkill({ reviewId: blocked.reviewId })).rejects.toMatchObject({ status: 400 });
    save("warn");
    const size = { width: 1440, height: 900 };
    surface = app ? await openDesktopWindow(app, servers.webUrl, size) : await openChrome(servers.webUrl, size);
    const page = surface;
    const capture = async (name: string) => {
      expect(await page.js("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
      await until(
        page,
        `[...document.querySelectorAll('[role=dialog] button')].filter(b=>b.clientWidth>10).every(b=>{
        const r=b.getBoundingClientRect();
        return r.left>=-1 && r.right<=innerWidth+1 && b.scrollWidth<=b.clientWidth+1;
      })`,
      );
      if (!out) return;
      mkdirSync(out, { recursive: true });
      await new Promise((resolve) => setTimeout(resolve, 400));
      writeFileSync(join(out, name + ".png"), Buffer.from(await page.screenshot(), "base64"));
    };
    const click = async (label: string) => {
      const button = `[...document.querySelectorAll("button")].find(b=>!b.disabled && (b.getAttribute("aria-label") || b.innerText.trim())===${JSON.stringify(label)})`;
      await until(page, `!!${button}`);
      await page.js(`(${button}.click(),true)`);
    };
    await page.signOut();
    await until(page, '!!document.querySelector("input[type=password]")');
    await page.type("input[type=email]", SAMPLE.email);
    await page.type("input[type=password]", PASSWORD);
    await page.enter();
    await until(page, "!!document.querySelector('[contenteditable=true]')");
    await page.go("/chat/" + COS + "?settings=skills");
    await until(page, 'document.body.innerText.includes("Most installed")');
    await capture("catalog");
    const width = app ? 900 : 390;
    await page.resize!({ width, height: 844 });
    await until(page, app ? "innerWidth <= 900 && innerWidth >= 768" : "innerWidth === 390");
    await until(
      page,
      app
        ? 'document.body.innerText.includes("PDF, Word and Excel")'
        : '!document.body.innerText.includes("PDF, Word and Excel")',
    );
    await capture("catalog-" + width);
    const topics = await page.js(`[...document.querySelectorAll("button")].filter(b=>b.getClientRects().length)
      .map(b=>b.querySelector("span")?.textContent.trim()).filter(t=>["Official","Writing","Design","Code","Files","All topics"].includes(t))`);
    expect(topics).toEqual(
      app
        ? ["Official", "Writing", "Design", "Code", "Files", "All topics"]
        : ["Official", "Writing", "Design", "All topics"],
    );
    await click("Add Weekly Review");
    await until(page, 'document.body.innerText.includes("Reads outside the folder.")');
    await capture("warning-" + width);
    await page.resize!({ width: 1440, height: 900 });
    await until(page, "innerWidth >= 1400");
    await capture("warning");
    if (app) {
      await click("Install");
    } else {
      await page.resize!({ width: 390, height: 844 });
      const action = "document.querySelector('[data-slot=action-bar] button')";
      await until(page, `${action}?.innerText.trim()==="Install"`);
      // Wait for the header and scroll area to finish changing size after the resize.
      await page.js("document.fonts.ready.then(() => true)");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await page.js(`(()=>{
        const area = document.querySelector('[data-testid=skill-review]').parentElement;
        area.scrollTop = area.scrollHeight;
        return true;
      })()`);
      await until(
        page,
        `(()=>{
        const button = ${action}.getBoundingClientRect();
        const review = document.querySelector('[data-testid=skill-review]');
        const lastFile = [...review.querySelectorAll('button')].at(-1).getBoundingClientRect();
        const area = review.parentElement;
        return button.bottom <= innerHeight - 8 && button.width >= innerWidth - 34 && button.height >= 44 &&
          area.scrollTop > 0 && area.scrollHeight-area.scrollTop-area.clientHeight <= 1 &&
          lastFile.bottom <= area.getBoundingClientRect().bottom && lastFile.top > 0 &&
          review.getBoundingClientRect().bottom <= button.top - 8;
      })()`,
      );
      await capture("scrolled-390");
      await page.js(`${action}.focus()`);
      await page.enter();
    }
    await poll(async () => (await api.listSkills()).length === 1);
    expect(await api.listSkills()).toMatchObject([{ ...source, commitSha }]);
  } finally {
    await surface?.close();
    studio.close();
  }
});
