import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDaemon } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome } from "./measure/surface";
import { COMPOSER, until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["COMPUTER_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
const daemon = new FakeDaemon({});
let studio: Studio;
let id: string;
beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3680, emulatePort: 4680, fakePort: 4681, instaboxPort: 4682 });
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
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(() => {
  daemon.close();
  studio?.close();
});

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "asks the User before replacing a Coding Agent at %i px",
  async (width) => {
    const { api } = studio;
    const choice = { agent: "claude-code", agentComputer: id } as const;
    await api.setBotBrain(COS, choice);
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
      await until(surface, 'document.body.innerText.includes("Model and effort")');
      await capture("details");
      await click("Bots can use it");
      await until(surface, 'document.body.innerText.includes("Needs another coding agent")');
      expect(
        await surface.js(
          'document.querySelectorAll("[role=dialog]")[document.querySelectorAll("[role=dialog]").length-1].innerText',
        ),
      ).toEqual(expect.stringMatching(/(?=.*Chief of Staff)(?=.*Code Bot)/s));
      await capture("confirm");
      await click("Turn off");
      await until(
        surface,
        'document.querySelector(\'[aria-label="Claude Code"][role=switch]\')?.getAttribute("aria-checked")==="false"',
      );
      await capture("off");
      await surface.go("/chat/" + COS);
      await until(
        surface,
        "!!document.querySelector('[contenteditable=true]') && !document.querySelector('[role=dialog]')",
      );
      await surface.type(COMPOSER, "Check this change " + width);
      await surface.enter();
      await until(surface, 'document.body.innerText.includes("Choose a coding agent")', 15000);
      await until(
        surface,
        'document.body.innerText.includes("Chief of Staff used Claude Code. You turned it off on MacBook Pro.")',
      );
      await capture("choose");
      await click("Use Codex");
      await poll(async () => (await api.getBotSettings(COS)).brain.agent === "codex");
      expect((await api.getBotSettings("code-bot")).brain.agent).toBe("claude-code");
      expect((await api.listCodingRuns(COS)).runs).toEqual([]);
      await api.computerAction({ action: "agent", id, agent: "claude-code", enabled: true });
    } finally {
      await surface.close();
    }
  },
);
