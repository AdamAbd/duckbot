import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openChrome, openDesktopWindow } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio } from "./screens/studio";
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

it("opens a synthetic picture from Settings and leaves the view", async () => {
  const app = process.env["COMPUTER_DESKTOP_APP"];
  const size = { width: 1440, height: 900 };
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
    await surface.js(`(${button("Disconnect")}.click(),true)`);
    await until(surface, '!location.href.includes("view=screen")');
  } finally {
    await surface.close();
    if (profile) rmSync(profile, { recursive: true, force: true });
  }
});
