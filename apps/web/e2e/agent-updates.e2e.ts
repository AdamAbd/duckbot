import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["UPDATE_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
async function capture(surface: SurfaceDriver, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  for (const theme of ["light", "dark"]) {
    await surface.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
    await surface.js("document.fonts.ready.then(()=>true)");
    await new Promise((resolve) => setTimeout(resolve, 400));
    const file = join(out, name + "-" + theme);
    writeFileSync(file + ".png", Buffer.from(await surface.screenshot(), "base64"));
    writeFileSync(
      file + ".json",
      JSON.stringify(
        await surface.js(
          `[...document.querySelectorAll('[role=dialog],[role=alertdialog],h2,button')].filter(e=>e.offsetWidth).map(e=>{const s=getComputedStyle(e);return [e.textContent.slice(0,40),e.getBoundingClientRect().toJSON(),s.fontSize,s.fontWeight,s.color,s.padding,s.borderRadius,s.gap]})`,
        ),
      ),
    );
  }
}

it.each(out ? [1440, 390] : [1440])(
  "updates installed Coding Agents once, after the Run at %i px",
  async (width) => {
    const servers = await startM3Servers({ webPort: 3692, emulatePort: 4692, fakePort: 4693, instaboxPort: 4694 });
    const studio = new Studio(servers, []);
    const repo = makeGitRepo(mkdtempSync(join(tmpdir(), "updates-")));
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let failed = false;
    const daemon = new FakeDaemon({
      protocol: 2,
      folders: [{ path: repo, name: "Reports" }],
      agents: (["codex", "claude-code"] as const).map((agent) => ({
        agent,
        installed: true,
        login: "signed_in",
        authMethods: ["local_login", "api_key"],
        version: "1.0.0",
        latestVersion: "1.1.0",
      })),
      update: async (item) => {
        if (item.agent === "codex" && !failed) {
          failed = true;
          await hold;
          return false;
        }
        return true;
      },
    });
    const profile = app ? mkdtempSync(join(tmpdir(), "duckbot-update-")) : undefined;
    let surface: SurfaceDriver | undefined;
    try {
      await studio.signUp();
      await studio.seedBots();
      const { api } = studio;
      const { code, pairingId } = await daemon.startPairing(servers.webUrl);
      await api.confirmDesktopPairing(code);
      const id = await daemon.pollPairing(servers.webUrl, pairingId);
      await daemon.connect(servers.webUrl);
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
      const size = { width, height: width === 390 ? 844 : 900 };
      surface = app
        ? await openDesktopWindow(app, servers.webUrl, size, profile)
        : await openChrome(servers.webUrl, size);
      await surface.signOut();
      await until(surface, '!!document.querySelector("input[type=password]")');
      await surface.type("input[type=email]", SAMPLE.email);
      await surface.type("input[type=password]", PASSWORD);
      await surface.enter();
      await until(surface, `!!document.querySelector('[contenteditable="true"]')`);
      await surface.go("/chat/" + COS + "?settings=computers&desktop=" + id);
      await until(surface, `!!document.querySelector('[aria-label="Codex details"]')`);
      await surface.js(`(document.querySelector('[aria-label="Codex details"]').click(),true)`);
      await until(surface, 'document.body.innerText.includes("Update ready")');

      await capture(surface, "details-" + width);
      await surface.go("/chat/" + COS);
      await until(surface, "!document.querySelector('[role=dialog]')");
      await surface.go("/chat/" + COS + "?settings=computers");
      await until(surface, 'document.body.innerText.includes("Update all")');
      await capture(surface, "ready-" + width);
      const run = await api.startCodingRun(COS, { agent: "claude-code", projectDir: repo, prompt: "Review [ask]" });
      await poll(async () => (await api.listApprovals(COS)).some((a) => a.runId === run.id));
      await surface.js(
        `([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Update all").click(),true)`,
      );
      await until(
        surface,
        'document.body.innerText.includes("After this Run") && document.body.innerText.includes("Updating")',
      );
      await capture(surface, "updating-" + width);
      expect(daemon.received.filter((f) => f.name === "agents.update")).toHaveLength(1);
      release();
      await until(surface, 'document.body.innerText.includes("Update failed")', 25000);
      await capture(surface, "failed-" + width);
      expect((await api.getComputers()).desktops[0]?.agents.find((a) => a.agent === "codex")?.version).toBe("1.0.0");
      await surface.js(
        `([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Try again").click(),true)`,
      );
      await api.stopCodingRun(COS, run.id);
      await poll(async () => (await api.getComputers()).desktops[0]?.agents.every((a) => a.version === "1.1.0"));
      expect(daemon.received.filter((f) => f.name === "agents.update")).toHaveLength(3);
    } finally {
      release();
      await surface?.close();
      if (profile) rmSync(profile, { recursive: true, force: true });
      daemon.close();
      studio.close();
      rmSync(repo, { recursive: true, force: true });
    }
  },
  120000,
);
