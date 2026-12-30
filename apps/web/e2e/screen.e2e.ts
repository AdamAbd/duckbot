import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openChrome, openDesktopWindow } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

let studio: Studio;
let targetId: string;
beforeAll(async () => {
  const servers = await startM3Servers({
    webPort: 3791,
    emulatePort: 4791,
    fakePort: 4792,
    instaboxPort: 4793,
    syntheticScreen: true,
  });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  const { api } = studio;
  await api.saveSecret({
    name: "INSTABOX_API_KEY",
    kind: "instabox-key",
    vendor: null,
    binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
    value: "ibk_e2e_0001",
  });
  targetId = (await api.computerAction("create")).computer!.id;
  await api.updateBotSettings(COS, { execution: "computer", sandboxAccount: "PRIMARY" });
});
afterAll(() => studio?.close());

it("checks Policy again on connection and closes a disconnected session", async () => {
  const { api } = studio;
  const scope = { bot: COS, targetId, surface: "web", mode: "view" } as const;
  const grant = await api.screen({ ...scope, action: "issue" });
  if (grant.kind !== "grant") throw Error();
  await api.updatePolicy(COS, { preset: "ask-everything" });
  await expect(api.screen({ ...scope, action: "connect", key: grant.key })).rejects.toMatchObject({ status: 403 });
  await api.updatePolicy(COS, { preset: "ask-for-changes" });
  const next = await api.screen({ ...scope, action: "issue" });
  if (next.kind !== "grant") throw Error();
  const session = await api.screen({ ...scope, action: "connect", key: next.key });
  if (session.kind !== "picture") throw Error();
  await expect(api.screen({ ...scope, action: "connect", key: next.key })).rejects.toMatchObject({ status: 403 });
  const start = Date.now();
  expect((await api.screen({ ...scope, action: "disconnect", key: session.key })).kind).toBe("ended");
  await expect(api.screen({ ...scope, action: "frame", key: session.key })).rejects.toMatchObject({ status: 403 });
  expect(Date.now() - start).toBeLessThan(5000);
  const history = JSON.stringify(
    await Promise.all([api.listMessages(COS), api.exportMemory(COS, "json"), api.activityLog(COS)]),
  );
  for (const value of [grant.key, next.key, session.key, "data:image/svg+xml", "Contract renewal", "ibk_e2e_0001"])
    expect(history.includes(value)).toBe(false);
});

it("waits for another Bot, prevents new Runs and checks Policy again before control", async () => {
  const { api } = studio;
  const other = "code-bot";
  await api.updateBotSettings(other, { execution: "computer", sandboxAccount: "PRIMARY" });
  await api.saveSecret({
    name: "ANTHROPIC_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
    value: "sk-ant-e2e-" + crypto.randomUUID(),
  });
  const start = () =>
    api.startCodingRun(other, { executor: "computer", agent: "claude-code", prompt: "Review [slow]" });
  const run = await start();
  const scope = { bot: COS, targetId, surface: "web", mode: "view" } as const;
  const grant = await api.screen({ ...scope, action: "issue" });
  if (grant.kind !== "grant") throw Error();
  const session = await api.screen({ ...scope, action: "connect", key: grant.key });
  if (session.kind !== "picture") throw Error();
  const take = { ...scope, mode: "control", action: "take", key: session.key } as const;
  await expect(api.screen(take)).rejects.toMatchObject({ status: 403 });
  await api.updatePolicy(COS, { levels: { write: "allow" } });
  expect(await api.screen(take)).toEqual({ kind: "busy" });
  expect((await api.stopCodingRun(other, run.id)).stopped).toBe(true);
  // Stop can acknowledge the request while the Computer still reports an active Run.
  await poll(
    async () => {
      await api.screen({ ...scope, action: "frame", key: session.key });
      return !(await api.listCodingRuns(other, "active")).runs.length;
    },
    15000,
    "the Run to stop",
  );
  const reserved = await api.screen(take);
  if (reserved.kind !== "grant") throw Error();
  const control = { ...take, action: "control", grant: reserved.key } as const;
  await api.updatePolicy(COS, { levels: { write: "deny" } });
  await expect(api.screen(control)).rejects.toMatchObject({ status: 403 });
  await api.updatePolicy(COS, { levels: { write: "allow" } });
  const active = await api.screen(control);
  if (active.kind !== "picture" || active.control?.kind !== "mine") throw Error();
  await expect(start()).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Give back control") });
  expect((await api.listApprovals(COS, "pending")).length).toBe(0);
  expect(await api.screen({ ...take, action: "release", id: active.control.id })).toMatchObject({
    control: { kind: "view" },
  });
  await api.screen({ ...scope, key: session.key, action: "disconnect" });
  const resumed = await start();
  await api.stopCodingRun(other, resumed.id);
  await poll(async () => !(await api.listCodingRuns(other, "active")).runs.length, 15000, "the resumed Run to stop");
});

const out = process.env["COMPUTER_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
it.each(out ? (app ? [1440, 900] : [1440, 390]) : [1440])("takes control and gives it back at %i px", async (width) => {
  await studio.api.updatePolicy(COS, { levels: { write: "allow" } });
  const size = { width, height: 900 };
  const origin = studio.servers.webUrl;
  const profile = app ? mkdtempSync(join(tmpdir(), "duckbot-screen-")) : undefined;
  const surface = app ? await openDesktopWindow(app, origin, size, profile) : await openChrome(origin, size);
  try {
    if (!app) await surface.signOut();
    await until(surface, '!!document.querySelector("input[type=password]")');
    await surface.type("input[type=email]", SAMPLE.email);
    await surface.type("input[type=password]", PASSWORD);
    await surface.enter();
    await until(surface, "!!document.querySelector('[contenteditable=\"true\"]')");
    await surface.go("/chat/" + COS + "?settings=computers&computer=" + targetId);
    const button = (text: string) =>
      `[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)})`;
    await until(surface, `!!${button("Open")}`);
    await surface.js(`(${button("Open")}.click(),true)`);
    await until(
      surface,
      `location.href.includes("view=screen") && document.body.innerText.includes("Connected") && !!document.querySelector('img[alt="Computer screen"]')?.naturalWidth`,
    );
    expect(await surface.js('document.body.innerText.includes("View only")')).toBe(true);
    expect(await surface.js(`location.href.includes("target="+${JSON.stringify(targetId)})`)).toBe(true);
    const capture = async (name: string) => {
      expect(await surface.js("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
      if (out) {
        mkdirSync(out, { recursive: true });
        await new Promise((r) => setTimeout(r, 400));
        writeFileSync(join(out, name + "-" + width + ".png"), Buffer.from(await surface.screenshot(), "base64"));
      }
    };
    if (out) {
      await capture("view");
      const disconnect = `${button("Disconnect")}.getBoundingClientRect()`;
      const position = await surface.js(`[${disconnect}.x,${disconnect}.y]`);
      await surface.js(
        `(()=>{const fetch=window.fetch;window.fetch=function(input,...args){if(String(input).includes("/api/computers"))return Promise.reject(new TypeError("synthetic loss"));return fetch.call(this,input,...args);};window.restoreTestFetch=()=>window.fetch=fetch;return true})()`,
      );
      await until(surface, 'document.body.innerText.includes("You see an older picture")', 10000);
      await capture("lost");
      expect(await surface.js(`[${disconnect}.x,${disconnect}.y]`)).toEqual(position);
      await surface.js("(window.restoreTestFetch(),true)");
      await until(surface, 'document.body.innerText.includes("Connected")', 10000);
    }
    await until(surface, `!!${button("Take control")}`, 10000);
    await surface.js(`(${button("Take control")}.click(),true)`);
    await until(surface, 'document.body.innerText.includes("The Bot pauses")', 5000);
    await capture("confirm");
    await surface.js(
      `([...document.querySelectorAll("button")].filter(b=>b.innerText.trim()==="Take control").at(-1).click(),true)`,
    );
    await until(surface, `!!${button("Give back")} && document.body.innerText.includes("You have control")`, 10000);
    await capture("control");
    await surface.js(`(${button("Give back")}.click(),true)`);
    await until(surface, `!!${button("Take control")} && document.body.innerText.includes("View only")`, 10000);
    await capture("released");
    if (width === 1440) {
      const { api } = studio;
      const scope = { bot: COS, targetId, mode: "view", surface: "web" } as const;
      const grant = await api.screen({ ...scope, action: "issue" });
      if (grant.kind !== "grant") throw Error();
      const view = await api.screen({ ...scope, action: "connect", key: grant.key });
      if (view.kind !== "picture") throw Error();
      const take = { ...scope, mode: "control", action: "take", key: view.key } as const;
      const reservation = await api.screen(take);
      if (reservation.kind !== "grant") throw Error();
      const previous = await api.screen({ ...take, action: "control", grant: reservation.key });
      if (previous.kind !== "picture" || previous.control?.kind !== "mine") throw Error();
      await until(
        surface,
        `!!${button("Use it here")} && document.body.innerText.includes("You have control on")`,
        5000,
      );
      await api.screen({ ...scope, action: "frame", key: view.key });
      await capture("other");
      await surface.js(`(${button("Use it here")}.click(),true)`);
      await until(surface, 'document.body.innerText.includes("Control ends on")', 5000);
      await surface.js(`(${button("Take control")}.click(),true)`);
      await until(surface, `!!${button("Give back")}`, 5000);
      await expect(api.screen({ ...take, action: "keep", id: previous.control.id })).rejects.toMatchObject({
        status: 403,
      });
      await api.screen({ ...scope, action: "disconnect", key: view.key });
    }
    await surface.js(`(${button("Disconnect")}.click(),true)`);
    await until(surface, '!location.href.includes("view=screen")');
  } finally {
    await surface.close();
    if (profile) rmSync(profile, { recursive: true, force: true });
  }
});
