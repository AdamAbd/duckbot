import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { openChrome, openDesktopWindow, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { SAMPLE } from "./screens/sample";
import { PASSWORD, Studio } from "./screens/studio";
import { drafts } from "./screens/catalog-drafts";
import { appName } from "@duckbot/domain";
import { seedReadyBots } from "./screens/ready";
import { changeD1, startServers } from "./servers";

it("finds a published Bot and adds only the confirmed copy with all access off", async () => {
  const servers = await startServers({ webPort: 3793, emulatePort: 4793, fakePort: 4794 });
  const studio = new Studio(servers, []);
  const { api } = studio;
  const desktop = process.env["READY_DESKTOP_APP"];
  const out = process.env["BOT_SHOTS"];
  let surface: SurfaceDriver | undefined;
  try {
    await studio.signUp();
    await studio.seedBots();
    await api.createBot({ name: "Writer" });
    const ids = seedReadyBots(servers.stateDir);
    const id = ids[0]!;
    const catalog = await api.readyBots();
    expect(catalog).toHaveLength(9);
    expect(JSON.stringify(catalog)).not.toMatch(
      /hidden sample|private phrase|private answer|"(fixture|expected|results)":/,
    );
    await expect(api.addReadyBot({ id, version: 2, name: "Stale" })).rejects.toMatchObject({ status: 409 });
    changeD1(
      servers.stateDir,
      "INSERT INTO skill_stops(repo,path,reason) VALUES(?,?,?)",
      "adamabd/duckbot",
      "catalog/skills/draft-reply",
      "Stopped after publication",
    );
    await expect(api.addReadyBot({ id, version: 1, name: "Stopped" })).rejects.toMatchObject({ status: 409 });
    expect((await api.listBots()).some((bot) => bot.readyId === id)).toBe(false);
    changeD1(
      servers.stateDir,
      "DELETE FROM skill_stops WHERE repo=? AND path=?",
      "adamabd/duckbot",
      "catalog/skills/draft-reply",
    );
    const size = { width: 1440, height: 900 };
    const page = desktop
      ? await openDesktopWindow(desktop, servers.webUrl, size)
      : await openChrome(
          servers.webUrl,
          size,
          `
 const originalFetch=window.fetch;
 window.fetch=async (...args)=>{
 if(String(args[0]?.url||args[0]).endsWith("/api/ready-bots") && sessionStorage.hold){
 while(sessionStorage.hold==="wait") await new Promise(r=>setTimeout(r,40));
 if(sessionStorage.hold==="fail")return new Response("{}",{status:500});
 }
 return originalFetch(...args);
 };`,
        );
    surface = page;
    const wait = (text: string) => until(page, `document.body.innerText.includes(${JSON.stringify(text)})`, 20000);
    const click = (text: string) =>
      until(
        page,
        `(()=>{const b=[...document.querySelectorAll("button")].reverse().find(b=>!b.disabled&&(b.getAttribute("aria-label")||b.innerText.trim())===${JSON.stringify(text)});if(!b)return false;b.click();return true})()`,
      );
    const shot = async (frame: string) => {
      for (const width of desktop ? [1440] : [1440, 390]) {
        if (!desktop) await page.resize!({ width, height: width === 390 ? 844 : 900 });
        for (const theme of out ? ["light", "dark"] : ["light"]) {
          await page.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
          await new Promise((resolve) => setTimeout(resolve, out ? 450 : 120));
          expect(await page.js("document.documentElement.scrollWidth<=innerWidth")).toBe(true);
          if (frame === "J29" && !desktop) {
            const offsets = await page.js(
              `(() => {
                const bottom = document.querySelector('button[aria-label="Inbox Helper"]').parentElement.getBoundingClientRect().bottom;
                return [...document.querySelectorAll("button")].filter(b=>b.innerText==="View all").map(b=>Math.round(b.getBoundingClientRect().top-bottom));
              })()`,
            );
            expect(offsets).toEqual(width === 1440 ? [20, 140, 260] : [20, 180, 340]);
          }
          if (!out) continue;
          mkdirSync(out, { recursive: true });
          const path = join(out, frame + "-" + width + "-" + theme);
          writeFileSync(path + ".png", Buffer.from(await page.screenshot(), "base64"));
          writeFileSync(
            path + ".json",
            JSON.stringify(
              await page.js(
                `[...document.querySelectorAll('[role=dialog] *')].filter(e=>e.getBoundingClientRect().width).map(e=>{let s=getComputedStyle(e),r=e.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(e);return [e.innerText?.slice(0,48)||e.placeholder||e.tagName,r.x,r.y,r.width,r.height,s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.gap,s.padding,s.borderRadius,t.getBoundingClientRect().width]})`,
              ),
            ),
          );
        }
      }
    };
    await page.signOut();
    await until(page, '!!document.querySelector("input[type=password]")');
    await page.type("input[type=email]", SAMPLE.email);
    await page.type("input[type=password]", PASSWORD);
    await page.enter();
    await until(page, '!!document.querySelector("[contenteditable=true]")');
    const path = "/chat/chief-of-staff?settings=bots";
    if (!desktop) await page.js('sessionStorage.hold="wait"');
    await page.go(path);
    if (!desktop) {
      await wait("Your 4 Bots");
      await shot("D1216B");
      await page.js('sessionStorage.hold="fail"');
      await wait("Try again");
      await shot("D1216C");
      await page.js('sessionStorage.removeItem("hold")');
      await click("Try again");
    }
    await wait("Inbox Helper");
    await shot("J29");
    const search = 'input[placeholder="Search Bots"]';
    await page.type(search, "tax return");
    await wait("No Bot for");
    await shot("D1216A");
    await page.go(path + "&q=Home%20and%20money");
    await wait("2 Bots");
    await wait("Invoice Helper");
    await wait("Meal Planner");
    await shot("J33-topic");
    await page.go(path + "&q=Gmail");
    await wait("3 Bots");
    await wait("Meeting Prep");
    await wait("Invoice Helper");
    await wait("Inbox Helper");
    await shot("J33");
    await page.go(path + "&q=Inbox%20Helper");
    await wait("1 Bot");
    await click("Add");
    await wait("By Duck Bot");
    await wait("Needed");
    await wait("Optional");
    await wait("4 Skills");
    await wait("2 Routines");
    await wait("Finds context for a reply");
    await wait("Asks before it deletes email");
    await shot("J30");
    await click("Add Bot");
    await wait("Add Inbox Helper?");
    await shot("J31");
    await click("Edit Bot name");
    await page.js("document.querySelector('input[aria-label=\"Bot name\"]').select()");
    await page.type('input[aria-label="Bot name"]', "My Inbox");
    await click("Add Bot");
    await wait("Open chat");
    await shot("J32");
    const copy = (await api.listBots()).find((b) => b.readyId === id)!;
    expect(copy).toMatchObject({ makerName: "Duck Bot", name: "My Inbox", isCopy: true });
    expect(await api.addReadyBot({ id, version: 1, name: "Retry" })).toMatchObject({ id: copy.id });
    expect(await api.getBotSettings(copy.slug)).toMatchObject({
      policy: { preset: "ask-for-changes" },
      appAccountChoices: { "*": false },
      disabledSkills: ["email-summary", "draft-reply", "inbox-triage", "follow-up"],
      copy: { apps: ["gmail", "slack"] },
    });
    expect((await api.listRoutines({ bot: copy.slug })).routines).toMatchObject([
      { status: "paused" },
      { status: "paused" },
    ]);
    expect(await api.listSkills()).toEqual([]);
    await click("Open chat");
    await wait("Connect Gmail");
    await wait("Not now");
    await page.go(path + "&ready=" + id);
    await click("Add another copy");
    await wait("Add another copy of Inbox Helper?");
    expect((await api.listBots()).filter((b) => b.readyId === id)).toHaveLength(1);
    await click("Add Bot");
    await wait("Your 6 Bots");
    await click("Your 6 Bots");
    await wait("Made by Duck Bot");
    expect((await api.listBots()).filter((b) => b.readyId === id)).toHaveLength(2);
    for (const [index, draft] of drafts.entries()) {
      if (index === 0) continue;
      const { name } = draft;
      const app = appName(draft.apps.find((a) => a.need === "Needed")!.toolkit);
      const question = draft.examples[0]!.question;
      await page.go(path + "&ready=" + ids[index]);
      await wait(question);
      await shot("J30" + index);
      await click("Add Bot");
      await wait("Add " + name + "?");
      await click("Add Bot");
      await wait("Open chat");
      await click("Open chat");
      await wait("Connect " + app);
      const added = (await api.listBots()).find((b) => b.readyId === ids[index])!;
      expect((await api.getBotSettings(added.slug)).policy.preset).toBe("ask-for-changes");
      expect((await api.listRoutines({ bot: added.slug })).routines).toMatchObject([{ status: "paused" }]);
    }
  } finally {
    await surface?.close();
    studio.close();
  }
}, 180000);
