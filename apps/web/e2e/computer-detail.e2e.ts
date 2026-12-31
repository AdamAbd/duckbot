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
const repo = makeGitRepo(mkdtempSync(join(tmpdir(), "computer-detail-")));
const daemon = new FakeDaemon({ folders: [{ path: repo, name: "Shop" }] });
let studio: Studio;
let desktopId: string;
let computerId: string;
let original: string;

beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3671, emulatePort: 4671, fakePort: 4672, instaboxPort: 4673 });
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
afterAll(() => {
  daemon.close();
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

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])("stops a Run on its Desktop at %i px", async (width) => {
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
    const run = await api.startCodingRun(COS, { projectDir: repo, agent: "codex", prompt: "Check the links [slow]" });
    await poll(async () => (await api.getCodingRun(COS, run.id)).output.length > 1);
    await surface.go("/chat/" + COS + "?settings=computers&desktop=" + desktopId);
    await until(surface, 'document.body.innerText.includes("In use by Chief of Staff")', 15000);
    await capture(surface, "desktop-" + width);
    expect((await api.listCodingRuns(COS, "active")).runs.map((r) => r.id)).toEqual([run.id]);
    const output = `document.querySelector('[data-testid="run-output"]')`;
    await surface.js(
      '([...document.querySelectorAll("[role=dialog] button")].find(b=>b.innerText.trim()==="See output").click(),true)',
    );
    await until(surface, `${output}?.innerText.includes("Planning the change")`, 10000);
    expect(await surface.js(`getComputedStyle(${output}).paddingTop`)).toBe("20px");
    expect(await surface.js(`getComputedStyle(${output}).paddingLeft`)).toBe("24px");
    const first = await surface.js(`${output}.innerText`);
    await until(surface, `${output}?.innerText !== ${JSON.stringify(first)}`, 10000);
    await capture(surface, "output-" + width);
    const start = Date.now();
    await surface.js(
      `([...${output}.closest('[role="dialog"]').querySelectorAll("button")].find(b=>b.innerText.trim()==="Stop").click(),true)`,
    );
    await poll(async () => (await api.getCodingRun(COS, run.id)).run.status === "cancelled", 5000);
    expect(Date.now() - start).toBeLessThan(5000);
    await until(surface, `${output}?.closest('[role="dialog"]').innerText.includes("Stopped")`, 5000);
    await surface.js(
      `([...${output}.closest('[role="dialog"]').querySelectorAll("button")].find(b=>b.textContent.trim()==="Close").click(),true)`,
    );
    await until(surface, 'document.body.innerText.includes("No active Runs")', 5000);
    expect((await api.listCodingRuns(COS, "active")).runs).toEqual([]);
    await surface.go("/chat/" + COS + "?settings=computers&computer=" + computerId);
    await until(surface, 'document.body.innerText.includes("Linux · Instabox")', 15000);
    await surface.js(`(document.querySelector('[aria-label="Add folder"]').click(),true)`);
    await until(surface, '!!document.querySelector("#computer-folder")', 5000);
    await surface.type("#computer-folder", "projects/shop");
    await capture(surface, "add-folder-" + width);
    await surface.js('([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Save").click(),true)');
    await until(
      surface,
      'document.body.innerText.includes("projects/shop") && !document.querySelector("#computer-folder")',
      10000,
    );
    expect(await surface.js('document.body.innerText.includes("This Computer has no screen")')).toBe(true);
    await capture(surface, "computer-" + width);
    const account = "PRIMARY";
    const { folders } = (await api.getComputers()).computer;
    expect(folders?.map((f) => f.path)).toEqual(["work", "projects/shop"]);
    await expect(api.updateBotSettings(COS, { sandboxFolder: "projects/shop" })).rejects.toMatchObject({
      status: 409,
    });
    await api.setBotBrain(COS, { agent: "codex", agentComputer: computerId });
    // The API changes the Main model outside the window. Refresh its cached Bot settings before opening the panel.
    const refresh = `document.querySelector('[aria-label="Refresh"]')`;
    await surface.js(`(${refresh}.click(),true)`);
    await until(surface, "/Used by[\\s\\S]*Chief of Staff/.test(document.body.innerText)", 15000);
    await surface.go("/chat/" + COS + "?panel=profile&view=computers");
    const project = `document.querySelector('[aria-label="projects/shop"]')`;
    await until(surface, `document.body.innerText.includes("Folders on ") && !!${project}`, 15000);
    await surface.js(`(${project}.click(),true)`);
    await poll(async () => (await api.getBotSettings(COS)).sandboxFolders?.[account] === "projects/shop");
    expect(await api.getBotSettings(COS)).toMatchObject({
      execution: "desktop",
      desktopId,
      workingFolder: repo,
      sandboxFolderIds: { [account]: folders![1]!.id },
    });
    await api.setBotBrain(COS, {});
    await surface.go("/chat/" + COS + "?settings=computers&computer=" + computerId);
    await until(surface, `!!document.querySelector('[aria-label="projects/shop options"]')`, 15000);
    await surface.js(`(document.querySelector('[aria-label="projects/shop options"]').focus(),true)`);
    await surface.enter();
    await until(surface, '!!document.querySelector("[role=menuitem]")', 5000);
    await surface.js(
      `([...document.querySelectorAll("[role=menuitem]")].find(m=>m.textContent==="Change folder").click(),true)`,
    );
    await until(surface, 'document.querySelector("#computer-folder")?.value === "projects/shop"', 5000);
    await surface.js('document.querySelector("#computer-folder").setSelectionRange(13,13) ?? true');
    await surface.type("#computer-folder", "-new");
    await capture(surface, "change-folder-" + width);
    await surface.js('([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Save").click(),true)');
    await until(
      surface,
      'document.body.innerText.includes("projects/shop-new") && !document.querySelector("#computer-folder")',
      10000,
    );
    const removeFolder = async () => {
      const { computer } = await api.getComputers();
      return api.computerAction({
        action: "remove-folder",
        account,
        folder: "projects/shop-new",
        computerId,
        folderId: computer.folders![1]!.id,
        folderRevision: computer.folderRevision!,
      });
    };
    const cloud = await api.startCodingRun(COS, {
      executor: "computer",
      agent: "claude-code",
      prompt: "Review [slow]",
    });
    try {
      await poll(async () => (await api.getCodingRun(COS, cloud.id)).output.length > 1, 10000);
      expect((await api.listCodingRuns(COS, "active")).runs.map((r) => r.id)).toContain(cloud.id);
      expect(cloud.folder).toMatch(/\/projects\/shop-new$/);
      await expect(removeFolder()).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining("Chief of Staff"),
      });
    } finally {
      await api.stopCodingRun(COS, cloud.id);
    }
    await poll(async () => !(await api.listCodingRuns(COS, "active")).runs.length);
    await removeFolder();
    await expect(api.updateBotSettings(COS, { sandboxFolder: "projects/shop-new" })).rejects.toMatchObject({
      status: 409,
    });
    expect(readFileSync(original, "utf8")).toBe("Keep me");
    expect(statSync(original).mode & 0o777).toBe(0o600);
    await api.updateBotSettings(COS, { sandboxFolder: null });
    if (width === 1440) {
      await studio.ask(COS, '/tool terminal {"command":"echo terminal-output"}');
      const terminal = (await api.listCodingRuns(COS)).runs.find((r) => r.kind === "terminal");
      expect(terminal).toMatchObject({ executor: "computer", agent: null, status: "succeeded", exitCode: 0 });
      await surface.go("/chat/" + COS);
      const seeOutput = '[...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="See output")';
      await until(surface, `!!${seeOutput}`, 15000);
      await surface.js(`(${seeOutput}.click(),true)`);
      await until(surface, `${output}?.innerText.includes("terminal-output")`, 10000);
      expect(await surface.js(`${output}.closest('[role="dialog"]').innerText.includes("Succeeded · Exit 0")`)).toBe(
        true,
      );
      if (out) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(join(out, "terminal-" + width + ".png"), Buffer.from(await surface.screenshot(), "base64"));
      }
      await surface.js(`(${output}.closest('[role="dialog"]').querySelector('[aria-label="Close"]').click(),true)`);
      await until(surface, `!${output}`, 5000);
      await surface.go("/chat/" + COS + "?settings=computers&computer=" + computerId);
      const viewScreen =
        '[...document.querySelectorAll("[role=dialog] button")].find(b=>b.innerText.trim()==="View screen")';
      await until(surface, `!!${viewScreen}`, 15000);
      await surface.js(`(${viewScreen}.click(),true)`);
      const windowOutput = '[...document.querySelectorAll("[role=dialog]")].at(-1)';
      await until(
        surface,
        `${windowOutput}.innerText.includes("This Computer has no screen") && !![...${windowOutput}.querySelectorAll("button")].find(b=>b.innerText.trim()==="See output" && !b.disabled) && !${windowOutput}.innerText.includes("View screen")`,
        10000,
      );
      if (out) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(join(out, "no-screen-" + width + ".png"), Buffer.from(await surface.screenshot(), "base64"));
      }
      await surface.js(
        `([...${windowOutput}.querySelectorAll("button")].find(b=>b.innerText.trim()==="See output").click(),true)`,
      );
      await until(surface, `${output}?.innerText.includes("terminal-output")`, 10000);
    }
  } finally {
    await surface.close();
  }
});
