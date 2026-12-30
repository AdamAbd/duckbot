import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["COMPUTER_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
const repo = makeGitRepo(mkdtempSync(join(tmpdir(), "installed-agents-")));
const daemon = new FakeDaemon({ folders: [{ path: repo, name: "Shop" }] });
let studio: Studio;
let id: string;
beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3695, emulatePort: 4695, fakePort: 4696, instaboxPort: 4697 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  const { api } = studio;
  const { code, pairingId } = await daemon.startPairing(servers.webUrl);
  await api.confirmDesktopPairing(code);
  id = await daemon.pollPairing(servers.webUrl, pairingId);
  await daemon.connect(servers.webUrl);
  await poll(async () => (await api.getComputers()).desktops.some((d) => d.presence === "online"));
  await api.detectDesktopAgents(id);
  await api.updateBotSettings(COS, { execution: "desktop", desktopId: id, workingFolder: repo });
  await api.updatePolicy(COS, { preset: "act-freely" });
  await api.saveSecret({
    name: "ANTHROPIC_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
    value: "sk-ant-e2e-" + crypto.randomUUID(),
  });
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(async () => {
  daemon.close();
  await poll(async () => !daemon.activeRuns().length, 5000);
  studio?.close();
  rmSync(repo, { recursive: true, force: true });
});

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "removes and adds an installed Coding Agent at %i px",
  async (width) => {
    const { api } = studio;
    const choice = { agent: "claude-code", agentComputer: id } as const;
    await api.setBotBrain(COS, choice);
    await expect(api.computerAction({ action: "remove-agent", id, agent: "claude-code" })).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("Main model"),
    });
    await api.setBotBrain("code-bot", choice);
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
      await surface.go("/chat/" + COS + "?settings=computers&desktop=" + id);
      await click("Claude Code details");
      await click("Remove from Duck Bot");
      await until(surface, 'document.body.innerText.includes("Choose another Main model")');
      const dialog = '[...document.querySelectorAll("[role=dialog]")].at(-1).innerText';
      expect(await surface.js(dialog)).toEqual(expect.stringMatching(/(?=.*Chief of Staff)(?=.*Code Bot)/s));
      await capture("idle");
      await click("Keep");
      await api.setBotBrain(COS, {});
      await api.setBotBrain("code-bot", {});
      await surface.go("/chat/" + COS);
      await until(surface, "!document.querySelector('[role=dialog]')");
      await surface.go("/chat/" + COS + "?settings=computers&desktop=" + id);
      await click("Claude Code details");
      await click("Remove from Duck Bot");
      await until(surface, 'document.body.innerText.includes("The app stays on the computer.")');
      await capture("remove");
      const run = await api.startCodingRun(COS, { agent: "claude-code", projectDir: repo, prompt: "Review [ask]" });
      await poll(async () => (await api.listApprovals(COS)).some((a) => a.runId === run.id));
      await expect(api.computerAction({ action: "remove-agent", id, agent: "claude-code" })).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining("Stop the Run"),
      });
      if (!(await surface.js('document.body.innerText.includes("Stop the Run")'))) await click("Remove");
      await until(surface, 'document.body.innerText.includes("Stop the Run")');
      await capture("refused");
      await click("Stop the Run");
      await poll(async () => (await api.getCodingRun(COS, run.id)).run.status === "cancelled");
      await click("Remove");
      await poll(async () => !(await api.getComputers()).desktops[0]!.agents.some((a) => a.agent === "claude-code"));
      await api.detectDesktopAgents(id);
      expect((await api.getComputers(true)).desktops[0]!.agents.some((a) => a.agent === "claude-code")).toBe(false);
      await expect(
        api.startCodingRun(COS, { agent: "claude-code", projectDir: repo, prompt: "Blocked" }),
      ).rejects.toMatchObject({ message: expect.stringContaining("off") });
      await click("Add a coding agent");
      await until(surface, 'document.body.innerText.includes("Already on this computer")');
      expect(await surface.js(dialog)).toMatch(/Claude Code.*Not installed yet.*OpenCode/s);
      await capture("add");
      await click("Add");
      await until(surface, `!!document.querySelector('[aria-label="Claude Code details"]')`);
      expect((await api.getComputers()).desktops[0]!.agents.some((a) => a.agent === "claude-code")).toBe(true);
    } finally {
      await surface.close();
    }
  },
);
