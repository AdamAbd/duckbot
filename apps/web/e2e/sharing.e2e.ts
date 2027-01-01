import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vite-plus/test";
import { WINDOW } from "./measure/data";
import { openChrome, openDesktopWindow, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { SAMPLE } from "./screens/sample";
import { PASSWORD, Studio } from "./screens/studio";
import { startServers } from "./servers";

it("shares a fixed version after sign-in and closes the link", async () => {
  const servers = await startServers({ webPort: 3771, emulatePort: 4771, fakePort: 4772 });
  const studio = new Studio(servers, []);
  const { api } = studio;
  const bot = "code-bot";
  const desktop = process.env["SHARING_DESKTOP_APP"];
  const out = process.env["SHARING_SHOTS"];
  let surface: SurfaceDriver | undefined;
  try {
    await studio.signUp();
    await studio.seedBots();
    // The local Echo Model uses this inert fixture. A Vault match always needs removal.
    await api.updateBotSettings(bot, { instructions: "sample-openai-key-0001" });
    const blocked = await api.changeShare(bot, { action: "check" });
    if (blocked.action !== "check") throw new Error("Missing Vault check.");
    expect(blocked.issues).toEqual([{ section: "Instructions", kind: "Vault value", required: true }]);
    await expect(
      api.changeShare(bot, { action: "publish", revision: blocked.revision, remove: [] }),
    ).rejects.toMatchObject({ status: 409 });
    const instructions = "Contact helper@example.test in /Users/example/project";
    await api.updateBotSettings(bot, { instructions });
    const checked = await api.changeShare(bot, { action: "check" });
    if (checked.action !== "check") throw new Error("Missing review.");
    expect(await api.getShare(bot)).toBeNull();
    await api.updateBotSettings(bot, { instructions: "A later change" });
    await expect(
      api.changeShare(bot, { action: "publish", revision: checked.revision, remove: [] }),
    ).rejects.toMatchObject({ status: 409 });
    await api.updateBotSettings(bot, { instructions });
    const saved = await api.changeShare(bot, { action: "publish", revision: checked.revision, remove: [] });
    if (saved.action !== "saved" || !saved.link) throw new Error("Missing link.");
    const { id } = saved.link;
    expect(await fetch(servers.webUrl + "/api/share/" + id).then((r) => r.status)).toBe(401);
    const page = desktop
      ? await openDesktopWindow(desktop, servers.webUrl, WINDOW)
      : await openChrome(servers.webUrl, WINDOW);
    surface = page;
    await page.signOut();
    await until(page, '!!document.querySelector("input[type=password]")');
    await page.go("/share/" + id);
    await until(page, '!!document.querySelector("input[type=password]") && location.href.includes("redirect=")', 30000);
    expect(await page.js('document.body.innerText.includes("Code Bot")')).toBe(false);
    await page.type("input[type=email]", SAMPLE.email);
    await page.type("input[type=password]", PASSWORD);
    await page.enter();
    const wait = (text: string) => until(page, `document.body.innerText.includes(${JSON.stringify(text)})`, 30000);
    const click = (text: string) =>
      until(
        page,
        `(()=>{const b=Array.from(document.querySelectorAll("button")).reverse().find(e=>!e.disabled && e.innerText.trim().startsWith(${JSON.stringify(text)}));if(!b)return false;b.click();return true})()`,
        15000,
      );
    async function shot(name: string) {
      if (!out) return;
      mkdirSync(out, { recursive: true });
      await new Promise((resolve) => setTimeout(resolve, 600));
      writeFileSync(join(out, name + ".png"), Buffer.from(await page.screenshot(), "base64"));
      expect(await page.js("document.documentElement.scrollWidth-innerWidth")).toBe(0);
    }
    await wait("Made by " + SAMPLE.user);
    await api.changeShare(bot, { action: "stop", id });
    await page.go("/chat/chief-of-staff?settings=bots&bot=code-bot");
    await click("Share this Bot");
    await wait("Never shared");
    await wait("People with the link can see your display name.");
    await shot("share");
    await click("Create link");
    await wait("Check this before you share");
    await shot("check");
    await click(desktop ? "Remove all" : "Remove both");
    await wait("Copy link");
    await shot("shared");
    const link = await api.getShare(bot);
    if (!link) throw new Error("Missing link.");
    expect(link.id).not.toBe(id);
    expect(link.id).toMatch(/^[a-f0-9]{64}$/);
    expect(link.url.endsWith("/share/" + link.id)).toBe(true);
    expect(Object.keys(link).sort()).toEqual(["apps", "copies", "id", "url", "version"]);
    expect((await api.getBotSettings(bot)).instructions).toBe(instructions);
    await api.updateBotSettings(bot, { instructions: "Edited" });
    expect(await api.readShare(link.id)).toEqual({
      version: link.version,
      name: "Code Bot",
      makerName: SAMPLE.user,
      character: "code-bot",
      instructions: "Contact [removed] in [removed]",
      skills: [],
      routines: [],
    });
    await api.updateBotSettings(bot, { instructions: "sample-openai-key-0001" });
    await click("Update the shared version");
    await wait("The link stays the same");
    await shot("publish");
    await click("Update");
    await wait("Must remove");
    expect((await api.readShare(link.id)).version).toBe(link.version);
    await click("Remove");
    await wait("Shared version updated");
    const updated = await api.readShare(link.id);
    expect(updated.version).not.toBe(link.version);
    expect(updated.instructions).not.toContain("sample-openai-key-0001");
    await click("Stop sharing");
    await wait(link.copies ? "copies that people already have stay with them" : "Existing copies stay");
    await shot("stop");
    await click("Stop sharing");
    await wait("Share this Bot");
    await expect(api.readShare(link.id)).rejects.toMatchObject({ status: 404 });
  } finally {
    await surface?.close();
    studio.close();
  }
}, 240000);
