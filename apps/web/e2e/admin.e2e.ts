import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiClient, type AdminBot, type ReadyDraft, type RouteBody } from "@duckbot/data";
import { FAKE_SKILL_SHA, FAKE_SKILL_NEXT_SHA } from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";
import { openChrome, openDesktopWindow, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { SAMPLE } from "./screens/sample";
import { PASSWORD, Studio, until as poll } from "./screens/studio";
import { startServers } from "./servers";

async function hidden(baseUrl: string, token?: string | null) {
  const headers = token ? { authorization: "Bearer " + token } : undefined;
  for (const path of [
    "/admin",
    "/admin/health",
    "/admin/bots",
    "/admin/bots/x/test",
    "/api/admin/bots",
    "/admin/skills",
    "/api/admin/skills",
    "/api/admin/analytics/30",
  ]) {
    const missing = path.startsWith("/api/") ? "/api/missing" : "/missing";
    const normal = await fetch(baseUrl + missing, { headers });
    const response = await fetch(baseUrl + path, { headers });
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe(normal.headers.get("content-type"));
    expect(await response.text()).toBe((await normal.text()).replace(missing, path));
  }
}

it("checks the Worker setting on direct requests and opens Admin from the owner menu", async () => {
  const ports = { webPort: 3781, emulatePort: 4781, fakePort: 4782 };
  const first = await startServers({ ...ports, env: { ADMIN_OWNER_ID: "" } });
  const owner = new Studio(first, []);
  let token: string | null = null;
  const makeClient = (baseUrl: string) =>
    createApiClient({
      baseUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (value) => void (token = value) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", baseUrl);
        return fetch(input, { ...init, headers });
      },
    });
  let client = makeClient(first.webUrl);
  let ownerId: string;
  try {
    await owner.signUp();
    await owner.seedBots();
    await owner.api.addLongTerm("chief-of-staff", "private-memory");
    await owner.api.setProfileEntry("chief-of-staff", { key: "Role", value: "private-profile" });
    await owner.ask("chief-of-staff", "private-chat");
    ownerId = (await owner.api.me()).user.id;
    await client.signInEmail({ email: SAMPLE.email, password: PASSWORD });
    expect(token).toBeTruthy();
    await hidden(first.webUrl, token);
  } finally {
    owner.close();
  }

  // Start a new local Worker with the same test accounts.
  const servers = await startServers({ ...ports, env: { DUCKBOT_E2E_STATE: first.stateDir, ADMIN_OWNER_ID: ownerId } });
  client = makeClient(servers.webUrl);
  const desktop = process.env["ADMIN_DESKTOP_APP"];
  const out = process.env["ADMIN_SHOTS"];
  let surface: SurfaceDriver | undefined;
  let profile: string | undefined;
  try {
    await hidden(servers.webUrl);
    await client.signUpEmail({ name: "Other", email: "other@example.test", password: PASSWORD });
    expect((await client.me()).user.id).not.toBe(ownerId);
    expect(await client.me()).not.toHaveProperty("canAdmin");
    await hidden(servers.webUrl, token);
    await expect(client.call("setInstallSource", { body: { counted: true } })).rejects.toMatchObject({ status: 404 });
    expect(
      (
        await fetch(servers.webUrl + "/api/admin/skills", {
          method: "POST",
          headers: { authorization: "Bearer " + token, origin: servers.webUrl },
        })
      ).status,
    ).toBe(404);
    await client.signInEmail({ email: SAMPLE.email, password: PASSWORD });
    expect((await fetch(servers.webUrl + "/admin", { headers: { authorization: "Bearer " + token } })).status).toBe(
      200,
    );
    const analytics = await client.call("adminAnalytics", { params: { period: "30" } });
    expect(analytics.total).toBe(2);
    expect(analytics.active).toBe(1);
    expect(analytics.services.find((s) => s.label === "Chat")?.duration).toEqual(expect.any(Number));
    const response = await fetch(servers.webUrl + "/api/admin/analytics/30", {
      headers: { authorization: "Bearer " + token },
    });
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.text();
    for (const value of [
      ownerId,
      SAMPLE.email,
      "private-memory",
      "private-chat",
      "private-profile",
      "sample-openai-key-0001",
    ])
      expect(body).not.toContain(value);
    const size = { width: 1440, height: 900 };
    if (desktop) {
      profile = mkdtempSync(join(tmpdir(), "duckbot-admin-"));
      surface = await openDesktopWindow(desktop, servers.webUrl, size, profile);
    } else {
      surface = await openChrome(servers.webUrl, size);
      await surface.signOut();
    }
    const page = surface;
    await until(page, '!!document.querySelector("input[type=password]")');
    await page.type("input[type=email]", SAMPLE.email);
    await page.type("input[type=password]", PASSWORD);
    await page.enter();
    await until(page, '!!document.querySelector("[contenteditable=true]")');
    if (profile) expect(existsSync(join(profile, "keyrings"))).toBe(true);
    await page.js("document.querySelector(\"[aria-label='Account menu']\").click()");
    await until(page, '!!document.querySelector("[role=menuitem]")');
    await page.js('[...document.querySelectorAll("[role=menuitem]")].find(e=>e.innerText.trim()==="Admin").click()');
    await until(page, 'document.body.innerText.includes("Analytics") && document.body.innerText.includes("Catalog")');
    await until(page, 'document.body.innerText.includes("Active Users, 30 days")');
    if (out) {
      mkdirSync(out, { recursive: true });
      await new Promise((resolve) => setTimeout(resolve, 500));
      writeFileSync(join(out, "admin.png"), Buffer.from(await page.screenshot(), "base64"));
    }
    await page.js('document.querySelector("nav button:nth-child(2)").click()');
    await until(page, 'document.body.innerText.includes("Who comes back")');
    if (out) writeFileSync(join(out, "users.png"), Buffer.from(await page.screenshot(), "base64"));
    await page.js('[...document.querySelectorAll("button")].find(e=>e.innerText.trim()==="7 days").click()');
    await until(page, 'document.body.innerText.includes("joined in 7 days")');
    const click = async (label: string, scope = "") => {
      const button = `[...document.querySelectorAll("${scope}button")].find(b=>!b.disabled && (b.getAttribute("aria-label") || b.querySelector('[data-slot=item-title]')?.innerText || b.innerText.trim())===${JSON.stringify(label)})`;
      await until(page, `!!${button}`);
      await page.js(`(${button}.click(),true)`);
    };
    const capture = async (name: string) => {
      if (!out) return;
      await new Promise((resolve) => setTimeout(resolve, 400));
      writeFileSync(join(out, "admin-skills-" + name + ".png"), Buffer.from(await page.screenshot(), "base64"));
    };
    await click("Features", "nav ");
    await until(
      page,
      'document.body.innerText.includes("Most connected Apps") && document.body.innerText.includes("What starts a Run")',
    );
    await capture("features");
    await click("Health", "nav ");
    await until(
      page,
      'document.body.innerText.includes("Failed Runs each day") && document.body.innerText.includes("Open logs") && document.body.innerText.includes("Notifications")',
    );
    await capture("health");
    await click("Skills", "nav ");
    await click("Add a Skill");
    await until(page, `!!document.querySelector("input[aria-label='GitHub link']")`);
    await page.type('input[aria-label="GitHub link"]', "github.com/acme/skills");
    await click("Find Skills");
    await until(page, 'document.querySelectorAll("input[type=radio]").length===3');
    await capture("add");
    await page.js(`document.querySelector("input[value='skills/weekly-review']").click()`);
    await click("Save draft");
    await until(page, 'document.body.innerText.includes("Safety checks")');
    await capture("draft");
    expect(await client.call("skillCatalog")).toEqual([]);
    const [draft] = await client.call("adminSkills");
    expect(draft).toMatchObject({ status: "draft", path: "skills/weekly-review", publisher: "acme" });
    const failed = await client.call("changeCatalog", {
      body: {
        id: draft!.id,
        revision: draft!.revision,
        action: "save",
        fields: { ...draft!, checks: [{ name: "Snyk", result: "fail" }] },
      },
    });
    await expect(
      client.call("changeCatalog", { body: { id: failed.id, revision: failed.revision, action: "publish" } }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await client.call("skillCatalog")).toEqual([]);
    const phoneFrame = async (name: string) => {
      if (desktop) return;
      expect(
        await page.js(
          "document.documentElement.scrollWidth <= 390 && [...document.querySelectorAll('main,nav,[role=dialog],[role=alertdialog]')].every(e=>e.scrollWidth<=e.clientWidth)",
        ),
        name,
      ).toBe(true);
      if (!out) return;
      for (const theme of ["light", "dark"]) {
        await page.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
        await capture(name + "-" + theme);
        writeFileSync(
          join(out, name + "-" + theme + ".json"),
          JSON.stringify(
            await page.js(
              `[...document.querySelectorAll('main *,nav *,[data-slot=drawer-content] *')].filter(e=>e.getBoundingClientRect().width).map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(e);return [e.innerText?.slice(0,48)||e.tagName,r.x,r.y,r.width,r.height,s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.gap,s.padding,s.borderRadius,t.getBoundingClientRect().width]})`,
            ),
          ),
        );
      }
      await page.js('document.documentElement.classList.remove("dark")');
    };
    if (!desktop) {
      await page.resize!({ width: 390, height: 844 });
      await page.go("/admin");
      await until(page, 'document.querySelector("nav")?.innerText.includes("1 needs results")');
      await phoneFrame("index");
      for (const [title, content] of [
        ["Overview", "Active Users each day"],
        ["Users", "Who comes back"],
        ["Features", "Most connected Apps"],
        ["Health", "Open logs"],
      ] as const) {
        await click(title, "nav ");
        await until(page, `document.querySelector("main")?.innerText.includes("${content}")`);
        await phoneFrame(title);
        await click("Admin");
      }
    } else {
      await click("Users", "nav ");
      await until(page, 'document.body.innerText.includes("Who comes back")');
    }
    await click("Skills", "nav ");
    await click("Weekly Review");
    await until(page, 'document.body.innerText.includes("Snyk failed")');
    await capture("failed");
    const chooseResult = async (name: string, label: string) => {
      const control = `document.querySelector('[role=combobox][aria-label="'+${JSON.stringify(name)}+'"]')`;
      await page.js(`${control}.click()`);
      await until(page, `${control}.getAttribute("aria-expanded")==="true"`);
      // A closing popup can remain in the portal while the next Select opens.
      const option = `[...document.querySelectorAll('[data-slot=select-content][data-open] [role=option]')].find(e=>e.textContent.trim()===${JSON.stringify(label)})`;
      await until(page, `!!${option}`);
      await page.js(`(${option}.click(),true)`);
      await until(
        page,
        `${control}.getAttribute("aria-expanded")!=="true" && ${control}.textContent.includes(${JSON.stringify(label)})`,
      );
    };
    await chooseResult("Snyk", "Warning");
    await click("Publish");
    await until(page, '!!document.querySelector("[role=dialog]")');
    await capture("confirm");
    await click("Publish", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("1 live")');
    await capture("list");
    expect(await client.call("skillCatalog")).toMatchObject([
      {
        path: "skills/weekly-review",
        commitSha: "0123456789abcdef0123456789abcdef01234567",
        checks: [{ name: "Snyk", result: "warn" }],
      },
    ]);
    const source = { source: "github" as const, repo: "acme/skills", path: "skills/weekly-review" };
    const pin = { source: "catalog" as const, id: draft!.id, expectedCommit: FAKE_SKILL_SHA };
    const review = await client.reviewSkill(pin);
    await client.installSkill({ reviewId: review.reviewId });
    if (!desktop) await click("Admin");
    await click("Overview", "nav ");
    await until(page, 'document.body.innerText.includes("Most added Skills")');
    if (!desktop) await click("Admin");
    await click("Skills", "nav ");
    await until(page, '!!document.querySelector("[role=switch]")');
    await page.js('document.querySelector("[role=switch]").click()');
    await until(page, 'document.querySelector("[role=switch]")?.getAttribute("aria-checked")==="true"');
    expect(await client.call("skillCatalog")).toMatchObject([{ installs: 1 }]);
    await phoneFrame("skills");
    await click("Weekly Review");
    await until(page, 'document.body.innerText.includes("Used") && document.body.innerText.includes("Removed")');
    await phoneFrame("live");
    await capture("live-counts");
    await click("Turn off");
    await until(page, 'document.querySelector("[role=dialog] input[type=radio]")?.checked');
    await phoneFrame("off");
    await click("Turn off", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("1 off")');
    expect(await client.call("skillCatalog")).toEqual([]);
    await expect(client.reviewSkill(pin)).rejects.toMatchObject({ status: 400 });
    expect(await client.listSkills()).toMatchObject([{ commitSha: FAKE_SKILL_SHA }]);
    await click("Weekly Review");
    await click("Turn on");
    await click("Turn on", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("1 live")');
    await click("Weekly Review");
    await click("Turn off");
    await until(page, 'document.querySelector("[role=dialog] input[type=radio]")?.checked');
    await page.js('document.querySelectorAll("[role=dialog] input[type=radio]")[1].click()');
    const reason = "Unsafe file access";
    await until(page, '!!document.querySelector("[role=alertdialog] input[maxlength]")');
    expect(await page.js('document.querySelector("[role=alertdialog] button").disabled')).toBe(true);
    const [liveSkill] = await client.call("adminSkills");
    await expect(
      client.call("changeCatalog", {
        body: { action: "stop", id: liveSkill!.id, revision: liveSkill!.revision, reason: "  " },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await page.type("[role=alertdialog] input[maxlength]", reason);
    await phoneFrame("stop");
    await capture("stop");
    await click("Stop for everyone", "[role=alertdialog] ");
    await until(page, 'document.body.innerText.includes("1 stopped")');
    expect(await client.call("skillCatalog")).toEqual([]);
    expect(await client.listSkills()).toMatchObject([{ ...source, stopReason: reason }]);
    await expect(client.reviewSkill(source)).rejects.toMatchObject({ status: 400 });
    if (!desktop) {
      await click("Weekly Review");
      await until(page, 'document.body.innerText.includes("Stopped for everyone")');
      await phoneFrame("stopped");
      await click("Back to Skills");
      await page.resize!(size);
      await until(page, '!!document.querySelector("nav")');
    }
    await fetch(servers.fakeUrl + "/__fake/skills/release", { method: "POST" });
    await click("Weekly Review");
    await until(page, 'document.body.innerText.includes("A new version is out")');
    expect(await page.js('document.querySelector("button[name=publish]").disabled')).toBe(true);
    expect(await page.js('document.body.innerText.includes("Stopped for everyone")')).toBe(true);
    expect(await page.js('document.body.innerText.includes("Unsafe file access")')).toBe(true);
    await capture("version-ready");
    await click("Review");
    await until(page, 'document.body.innerText.includes("What changed")');
    expect(await page.js('[...document.querySelectorAll("main pre")].map(e=>e.textContent)')).toEqual([
      "+ version: 1.3",
      "− echo collect",
      "+ echo collect more",
    ]);
    expect(
      await page.js(
        '[...document.querySelectorAll("main [role=combobox]")].filter(e=>e.textContent.includes("Select result")).length',
      ),
    ).toBe(3);
    await capture("comparison-1440");
    for (const width of desktop ? [900] : [900, 390]) {
      await page.resize!({ width, height: 844 });
      await until(page, width === 390 ? "innerWidth === 390" : "innerWidth >= 768 && innerWidth <= 900");
      await until(page, 'document.querySelectorAll("main pre").length === 3');
      // The viewport can change before React removes the full-width navigation.
      await until(page, `!!document.querySelector('nav[aria-label="Admin"]') === ${width !== 390}`);
      await capture("comparison-" + width);
      expect(
        await page.js(`(()=>{
        const main = document.querySelector("main");
        const buttons = main.querySelectorAll("button[type=submit]");
        if (buttons.length !== 1 || buttons[0].name !== "publish") return false;
        const publish = buttons[0].getBoundingClientRect();
        return main.scrollWidth <= main.clientWidth &&
          publish.left >= main.getBoundingClientRect().left && publish.right <= innerWidth;
      })()`),
      ).toBe(true);
    }
    expect(await page.js('document.querySelector("button[name=publish]").disabled')).toBe(true);
    for (const name of ["Gen Agent Trust Hub", "Socket", "Snyk"]) {
      await chooseResult(name, "Passed");
    }
    await click("Publish");
    await click("Publish", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("1 live")');
    expect(await client.call("skillCatalog")).toMatchObject([{ commitSha: FAKE_SKILL_NEXT_SHA }]);
    await page.resize!(size);
    await until(page, 'innerWidth >= 1400 && !!document.querySelector("nav")');
    const shots = process.env["READY_SHOTS"];
    const captureBot = async (frame: string) => {
      if (!shots) return;
      mkdirSync(shots, { recursive: true });
      for (const width of desktop ? [1440] : [1440, 390]) {
        await page.resize!({ width, height: width === 390 ? 844 : 900 });
        for (const theme of ["light", "dark"]) {
          await page.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
          await new Promise((resolve) => setTimeout(resolve, 350));
          expect(
            await page.js("document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth"),
          ).toBe(true);
          writeFileSync(
            join(shots, frame + "-" + width + "-" + theme + ".json"),
            JSON.stringify(
              await page.js(
                `[...document.querySelectorAll('[role=dialog], [role=dialog] *')].filter(e=>e.getBoundingClientRect().width).map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(e);return [e.innerText?.slice(0,48)||e.tagName,r.x,r.y,r.width,r.height,s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.gap,s.padding,s.borderRadius,t.getBoundingClientRect().width]})`,
              ),
            ),
          );
          writeFileSync(
            join(shots, frame + "-" + width + "-" + theme + ".png"),
            Buffer.from(await page.screenshot(), "base64"),
          );
        }
      }
      await page.js('document.documentElement.classList.remove("dark")');
      await page.resize!(size);
      await until(page, '!!document.querySelector("nav")');
    };
    const [checkedSkill] = await client.call("skillCatalog");
    const sample: ReadyDraft = {
      name: "Bug Finder",
      character: "code-bot",
      description: "Repeats bugs and writes the steps",
      topic: "Code",
      place: 1,
      instructions:
        "Ask for the page and what went wrong. Repeat the bug two times before you write the steps. Never change code.",
      apps: [
        { toolkit: "github", need: "Needed" },
        { toolkit: "linear", need: "Optional" },
      ],
      routines: [
        { title: "Check new bugs each morning", prompt: "Check for bugs", schedule: "0 9 * * *", timezone: "UTC" },
      ],
      limits: ["Never changes code"],
      skills: [checkedSkill!.id],
      examples: [
        "Why does login fail on Safari?",
        "Repeat bug 214 and write the steps",
        "Which open bugs are the same?",
      ].map((question, i) => ({ question, expected: i ? "Echo" : "Safari version", fixture: "Only use fake bugs" })),
    };
    const changeBot = (body: RouteBody<"changeReadyBot">) => client.call("changeReadyBot", { body });
    const testBot = ({ id, revision }: AdminBot) => changeBot({ action: "test", id, revision });
    const publishBot = ({ id, revision }: AdminBot) =>
      changeBot({ action: "publish", id, revision, changes: "Ask for the browser version first." });
    const saveBot = ({ id, revision }: AdminBot, fields: ReadyDraft) =>
      changeBot({ action: "save", id, revision, draft: fields });
    const original = await changeBot({ action: "create", draft: sample });
    await expect(publishBot(original)).rejects.toMatchObject({ status: 409 });
    const passing = { ...sample, examples: sample.examples.map((e) => ({ ...e, expected: "Echo" })) };
    const firstLive = await publishBot(await testBot(await saveBot(original, passing)));
    const secondLive = await publishBot(await testBot(await saveBot(firstLive, { ...passing, place: 2 })));
    const copy = await client.addReadyBot({ id: original.id, version: 2, name: "My Finder" });
    const tested = await testBot(await saveBot(secondLive, sample));
    expect(tested.version).toBe(3);
    await publishBot(
      await testBot(
        await changeBot({ action: "create", draft: { ...passing, name: "Code Reviewer", topic: "Start here" } }),
      ),
    );
    await changeBot({ action: "create", draft: { ...sample, name: "First draft" } });

    expect(tested.test?.results.map((r) => r.passed)).toEqual([false, true, true]);
    await expect(publishBot(tested)).rejects.toMatchObject({ status: 409 });
    await click("Bots", "nav ");
    await until(page, 'document.body.innerText.includes("Bug Finder")');
    await until(page, 'document.body.innerText.includes("Draft v3") && document.body.innerText.includes("Not tested")');
    await captureBot("P12");
    await click("Bug Finder");
    await until(page, 'document.body.innerText.includes("1 of 3 questions failed")');
    await until(page, 'document.body.innerText.includes("3 passed") && document.body.innerText.includes("today at")');
    await captureBot("P13");
    await click("See test");
    await until(page, 'document.body.innerText.includes("Test of Bug Finder")');
    await until(page, 'document.body.innerText.includes("Today at")');
    await captureBot("P14");
    const passed = await testBot(await saveBot(tested, passing));
    expect(passed.test?.results.every((r) => r.passed)).toBe(true);
    const edited = await saveBot(passed, { ...passing, place: 2 });
    expect(edited.test).toBeNull();
    await expect(publishBot(passed)).rejects.toMatchObject({ status: 409 });
    await expect(publishBot(edited)).rejects.toMatchObject({ status: 409 });
    const finalDraft = await testBot(edited);
    await page.go("/admin/bots/" + finalDraft.id);
    await click("Publish");
    await until(page, '!!document.querySelector("[role=dialog] input")');
    await page.type("[role=dialog] input", "Asks for the browser version first");
    await captureBot("P15");
    await click("Publish", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("2 live")');
    const published = (await client.call("adminBots")).find((bot) => bot.id === original.id);
    expect(published?.live).toBe(true);
    const later = await saveBot(published!, { ...passing, skills: ["unknown"] });
    expect(later.version).toBe(4);
    await expect(publishBot(await testBot(later))).rejects.toMatchObject({ status: 409 });
    await page.go("/admin/bots/" + original.id);
    await click("Turn off");
    await until(page, 'document.body.innerText.includes("Turn off Bug Finder?")');
    await captureBot("P16");
    await click("Turn off", "[role=dialog] ");
    await until(page, 'document.body.innerText.includes("1 live")');
    expect((await client.readyBots()).some((b) => b.id === original.id)).toBe(false);
    await expect(
      client.addReadyBot({ id: original.id, version: 3, name: "Another", after: copy.id }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await client.getBotSettings(copy.slug)).instructions).toBe(sample.instructions);
    expect((await client.call("adminBots")).find((b) => b.id === original.id)).toMatchObject({
      off: true,
      added: 1,
      holders: 1,
    });
    await click("Overview", "nav ");
    await until(
      page,
      'document.body.innerText.includes("Most added Bots") && document.body.innerText.includes("Bug Finder")',
    );
    // GitHub moves on after publication. The User must receive the reviewed commit.
    servers.fake.state.skillSha = "c".repeat(40);
    expect(await client.listSkills()).toMatchObject([{ commitSha: FAKE_SKILL_SHA, stopReason: reason }]);
    expect(await client.checkSkills()).toMatchObject({ updates: [{ commitSha: FAKE_SKILL_NEXT_SHA }] });
    await page.resize!(size);
    await until(page, 'innerWidth >= 1400 && !!document.querySelector("nav")');
    await page.js('[...document.querySelectorAll("button")].find(e=>e.innerText.trim()==="Back to chats").click()');
    await until(page, '!!document.querySelector("[contenteditable=true]")');
    await page.go("/chat/chief-of-staff?settings=skills&skill=weekly-review");
    await until(page, 'document.body.innerText.includes("Unsafe file access")');
    await click("Review", "[role=dialog] ");
    await until(page, '!!document.querySelector("[data-testid=skill-review]")');
    await capture("safe-update");
    await click("Update", "[role=dialog] ");
    await poll(async () => (await client.listSkills())[0]?.commitSha === FAKE_SKILL_NEXT_SHA);
    expect((await client.listSkills())[0]?.stopReason).toBeUndefined();
    await expect(client.reviewSkill({ ...source, ref: FAKE_SKILL_SHA })).rejects.toMatchObject({ status: 400 });
    if (!desktop && page.resize) {
      await page.resize({ width: 390, height: 844 });
      await page.go("/chat/chief-of-staff?settings");
      await until(page, "!!document.querySelector('[data-tab=\"admin\"] button')");
      await page.js("document.querySelector('[data-tab=\"admin\"] button').click()");
      await until(page, "!!document.querySelector('nav[aria-label=\"Admin\"]')");
    }
  } finally {
    try {
      await surface?.close();
    } finally {
      servers.stop();
      if (profile) rmSync(profile, { recursive: true, force: true });
    }
  }
}, 240000);
