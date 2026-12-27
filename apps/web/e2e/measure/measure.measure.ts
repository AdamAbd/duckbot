import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { PASSWORD, Studio } from "../screens/studio";
import { SAMPLE } from "../screens/sample";
import type { Servers } from "../servers";
import { PAGE_URL, SERVER_URL, build, startApp, webDir } from "./app";
import { LONG_CHAT_EXCHANGES, ROUNDS, SCROLL, WINDOW, exchange, longReply } from "./data";
import { scroll, stillPage, streamedReply, type FrameResult } from "./frames";
import { report } from "./report";
import { stolenPercent } from "./stats";
import { openChrome, openDesktopWindow } from "./surface";
import { COMPOSER, TASKS, runTask, until, type TaskResult } from "./tasks";

/** Five tasks and the frame times (docs/testing.md "Task times and frame times"). */

const OUT = resolve(webDir, process.env["MEASURE_OUT"] ?? "test-results/measure");
/** The Tauri application. Without it, only web is measured. */
const DESKTOP = process.env["MEASURE_DESKTOP_APP"];
const SURFACES = [
  {
    name: "web",
    build: "vp build --mode e2e (production React), vp preview",
    open: () => openChrome(PAGE_URL, WINDOW),
  },
  ...(DESKTOP
    ? [
        {
          name: "desktop-linux",
          build: "tauri build --debug --no-bundle (production React, debug Rust)",
          open: () => openDesktopWindow(DESKTOP, PAGE_URL, WINDOW),
        },
      ]
    : []),
];

/** The CPU counters of Linux. Other systems do not have them. */
const cpuCounters = () => (existsSync("/proc/stat") ? readFileSync("/proc/stat", "utf8") : null);

/** Only development React adds `_debugOwner` to its nodes. `null` means that the page has no React yet. */
const REACT_BUILD = `(() => {
  for (const element of document.querySelectorAll("body *")) {
    const key = Object.keys(element).find((k) => k.startsWith("__reactFiber$"));
    if (key) return "_debugOwner" in element[key] ? "development" : "production";
  }
  return null;
})()`;

const RENDERER = `(() => {
  const gl = document.createElement("canvas").getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "no WebGL";
})()`;

beforeAll(() => build());

describe.each(SURFACES)("$name", ({ name, build: buildName, open }) => {
  it("measures the five tasks and the frame times", async () => {
    const app = await startApp();
    // Only the sample data part of Studio: the measurement has its own browser.
    const studio = new Studio({ webUrl: SERVER_URL, stop: () => app.stop() } as Servers, []);
    const tasks: TaskResult[] = [];
    const frames: FrameResult[] = [];
    try {
      await studio.signUp();
      await studio.seedBots();
      for (let n = 1; n <= LONG_CHAT_EXCHANGES; n++) await studio.ask("code-bot", exchange(n));

      const surface = await open();
      const cpuBefore = cpuCounters();
      try {
        const user = { email: SAMPLE.email, password: PASSWORD };
        for (let round = 1; round <= ROUNDS; round++) {
          for (const task of TASKS) tasks.push(await runTask(surface, app, user, task, round));
        }
        // The Desktop application contains its own build of the interface, so check the page and not the files.
        await until(surface, `!!${REACT_BUILD}`);
        expect(await surface.js<string>(REACT_BUILD)).toBe("production");
        const chat = async (bot: string, text: string) => {
          await surface.go(`/chat/${bot}`);
          await until(
            surface,
            `!!document.querySelector('${COMPOSER}') && document.body.textContent.includes("${text}")`,
          );
          await new Promise((r) => setTimeout(r, 1_500));
        };
        for (let n = 1; n <= ROUNDS; n++) {
          await chat("code-bot", `Echo: Note ${LONG_CHAT_EXCHANGES}.`);
          frames.push(await stillPage(surface, n));
          frames.push(await scroll(surface, n));
          await chat("research-bot", n === 1 ? "Research Bot" : `Echo: Sample ${n - 1}.`);
          frames.push(await streamedReply(surface, n, () => studio.send("research-bot", longReply(n))));
        }
        const cpuAfter = cpuCounters();
        const result = {
          surface: name,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: webDir, encoding: "utf8" }).trim(),
          date: new Date().toISOString(),
          build: buildName,
          browser: surface.browser,
          renderer: await surface.js<string>(RENDERER),
          window: await surface.js<string>("`${innerWidth} × ${innerHeight} px, scale ${devicePixelRatio}`"),
          device: `${cpus()[0]?.model.trim()}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()} ${arch()} ${release()}`,
          stolenCpu: cpuBefore && cpuAfter ? `${stolenPercent(cpuBefore, cpuAfter)}%` : "not known",
          node: process.version,
          data: `${SAMPLE.user}, ${SAMPLE.bots.join(", ")}, ${SAMPLE.model}, ${LONG_CHAT_EXCHANGES} exchanges in the long chat`,
          tasks,
          frames,
        };
        mkdirSync(OUT, { recursive: true });
        writeFileSync(join(OUT, `${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
        writeFileSync(join(OUT, `${name}.md`), report(result));
        console.log(report(result));
      } finally {
        await surface.close();
      }
    } finally {
      studio.close();
    }
    expect(tasks.filter((t) => !t.completed)).toEqual([]);
    // A blocked scroll has good frame times too.
    const planned = 2 * SCROLL.speed * SCROLL.seconds;
    expect(frames.filter((f) => f.moved !== undefined && f.moved < planned * 0.9)).toEqual([]);
  });
});
