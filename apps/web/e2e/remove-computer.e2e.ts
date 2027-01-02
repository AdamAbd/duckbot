import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["COMPUTER_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
const repo = makeGitRepo(mkdtempSync(join(tmpdir(), "remove-computer-")));
const daemon = new FakeDaemon({ folders: [{ path: repo, name: "Shop" }] });
let studio: Studio;
let desktopId: string;
let computerId: string;
let original: string;

beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3685, emulatePort: 4685, fakePort: 4686, instaboxPort: 4687 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  const { api } = studio;
  const { code, pairingId } = await daemon.startPairing(servers.webUrl);
  await api.confirmDesktopPairing(code);
  desktopId = await daemon.pollPairing(servers.webUrl, pairingId);
  await daemon.connect(servers.webUrl);
  await poll(async () => (await api.getComputers()).desktops.some((d) => d.folders.length === 1));
  await api.detectDesktopAgents(desktopId);
  await api.updateBotSettings(COS, { execution: "desktop", desktopId, workingFolder: repo });
  await api.updatePolicy(COS, { preset: "act-freely" });
  await api.saveSecret({
    name: "ANTHROPIC_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
    value: `sk-ant-e2e-${crypto.randomUUID()}`,
  });
  await api.saveSecret({
    name: "INSTABOX_API_KEY",
    kind: "instabox-key",
    vendor: null,
    binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
    value: "ibk_e2e_0001",
  });
  computerId = (await api.computerAction("create")).computer!.id;
  const home = [...servers.instabox.state.machines.values()][0]!.home;
  const bot = (await api.listBots()).find((b) => b.slug === COS)!;
  const path = join(home, "duckbot", bot.id, "projects/shop");
  mkdirSync(path, { recursive: true });
  original = join(path, "notes");
  writeFileSync(original, "Keep me", { mode: 0o600 });
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(async () => {
  daemon.close();
  // The fake daemon saves the branch when its child exits. Keep the repository until then.
  await poll(async () => !daemon.activeRuns().length, 5000);
  studio?.close();
  rmSync(repo, { recursive: true, force: true });
});
async function capture(surface: SurfaceDriver, name: string) {
  await until(surface, 'document.body.innerText.includes("Information")');
  await surface.js("document.fonts.ready.then(()=>true)");
  if (out) {
    await new Promise((r) => setTimeout(r, 400));
    writeFileSync(join(out, name + ".png"), Buffer.from(await surface.screenshot(), "base64"));
  }
  expect(await surface.js("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
}

it("removes a Desktop waiting for Approval and a cloud Computer with a Run", async () => {
  const width = 1440;
  const size = { width, height: 900 };
  const origin = studio.servers.webUrl;
  const surface = app ? await openDesktopWindow(app, origin, size) : await openChrome(origin, size);
  try {
    await surface.signOut();
    await until(surface, '!!document.querySelector("input[type=password]")');
    await surface.type("input[type=email]", SAMPLE.email);
    await surface.type("input[type=password]", PASSWORD);
    await surface.enter();
    await until(surface, "!!document.querySelector('[contenteditable=\"true\"]')");
    const { api } = studio;
    const go = "/chat/" + COS + "?settings=computers&";
    const confirm = async () => {
      await until(
        surface,
        '[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Stop Runs and remove")',
      );
      await surface.js(
        '([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Stop Runs and remove").click(),true)',
      );
      await until(
        surface,
        'document.body.innerText.includes("Use command line") && !document.querySelector("[role=alertdialog]")',
        15000,
      );
    };
    const run = await api.startCodingRun(COS, {
      projectDir: repo,
      agent: "claude-code",
      prompt: "Check the login test [ask]",
    });
    await poll(async () => (await api.listApprovals(COS)).some((a) => a.runId === run.id));
    await surface.go(go + "desktop=" + desktopId);
    await until(surface, 'document.body.innerText.includes("Information")', 15000);
    const options = (await api.listDesktops()).desktops[0]!.name + " options";
    await surface.js(
      `([...document.querySelectorAll('button')].find(b=>b.getAttribute("aria-label")===${JSON.stringify(options)}).focus(),true)`,
    );
    await surface.enter();
    await until(
      surface,
      `[...document.querySelectorAll("[role=menuitem]")].some(m=>m.textContent.includes("Stops 1 Run"))`,
    );
    await surface.js(
      `([...document.querySelectorAll("[role=menuitem]")].find(m=>m.textContent.includes("Stops 1 Run")).click(),true)`,
    );
    await until(surface, 'document.body.innerText.includes("Waiting for Approval")');
    await capture(surface, "waiting");
    expect((await api.listDesktops()).desktops).toHaveLength(1);
    await confirm();
    expect((await api.listDesktops()).desktops).toHaveLength(0);
    expect((await api.getCodingRun(COS, run.id)).run.status).toBe("cancelled");
    expect((await api.listApprovals(COS, "pending")).some((a) => a.runId === run.id)).toBe(false);
    await expect(daemon.connect(origin)).rejects.toThrow();
    await expect(
      api.startCodingRun(COS, { desktopId, executor: "desktop", agent: "codex", prompt: "Check" }),
    ).rejects.toMatchObject({ message: expect.stringContaining("removed") });
    const cloud = await api.startCodingRun(COS, {
      executor: "computer",
      agent: "claude-code",
      prompt: "Review [slow]",
    });
    await surface.go(go + "computer=" + computerId + "&remove=1");
    await until(surface, 'document.body.innerText.includes("files stay at Instabox")', 15000);
    await until(surface, 'document.body.innerText.includes("Stops: Review")');
    await capture(surface, "cloud");
    await confirm();
    expect((await api.getComputers()).computer.computer).toBeNull();
    expect((await api.getCodingRun(COS, cloud.id)).run.status).toBe("cancelled");
    expect(readFileSync(original, "utf8")).toBe("Keep me");
    expect(statSync(original).mode & 0o777).toBe(0o600);
  } finally {
    await surface.close();
  }
});
