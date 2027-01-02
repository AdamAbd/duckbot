import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDaemon } from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["FOLDER_SHOTS"];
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
  "removes a folder while the paired Desktop is offline at %i px",
  async (width) => {
    const servers = await startM3Servers({ webPort: 3687, emulatePort: 4687, fakePort: 4688, instaboxPort: 4689 });
    const studio = new Studio(servers, []);
    const daemon = new FakeDaemon({
      protocol: 2,
      folders: [{ path: "/Users/test/Documents/Reports", name: "Reports" }],
    });
    const profile = app ? mkdtempSync(join(tmpdir(), "duckbot-folder-")) : undefined;
    let surface: SurfaceDriver | undefined;
    try {
      await studio.signUp();
      await studio.seedBots();
      const { api } = studio;
      const { code, pairingId } = await daemon.startPairing(servers.webUrl);
      await api.confirmDesktopPairing(code);
      const id = await daemon.pollPairing(servers.webUrl, pairingId);
      await daemon.connect(servers.webUrl);
      await poll(async () => !!(await api.getComputers()).desktops[0]?.canRemoveFolder);
      daemon.close();
      await poll(async () => (await api.getComputers()).desktops[0]?.presence === "offline");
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
      await until(surface, `!!document.querySelector('[aria-label="Add folder"]')`);
      await surface.js(`(document.querySelector('[aria-label="Add folder"]').click(),true)`);
      await until(surface, '!!document.querySelector("#desktop-folder")');
      await surface.type("#desktop-folder", "~/Work/site");
      await capture(surface, "add-" + width);
      await surface.js(
        `([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Send request").click(),true)`,
      );
      await until(surface, 'document.body.innerText.includes("Allow it on MacBook Pro")');
      await capture(surface, "waiting-" + width);
      const waiting = (await api.getComputers()).desktops[0]!;
      expect(waiting.folders).toHaveLength(1);
      expect(waiting.folderRequest?.path).toBe("~/Work/site");
      await surface.js(
        `([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Cancel").click(),true)`,
      );
      await poll(async () => !(await api.getComputers()).desktops[0]?.folderRequest);
      await until(surface, '!document.body.innerText.includes("Allow it on MacBook Pro")');
      const menu = `document.querySelector('[aria-label="~/Documents/Reports options"]')`;
      await until(surface, "!!" + menu, 15000);
      await surface.js("(" + menu + ".click(),true)");
      const remove = `[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==="Remove folder")`;
      await until(surface, "!!" + remove);
      await surface.js("(" + remove + ".click(),true)");
      await until(surface, 'document.body.innerText.includes("Remove this folder?")');
      await capture(surface, "remove-" + width);
      await surface.js(
        `([...document.querySelectorAll('[role=alertdialog] button')].find(b=>b.innerText.trim()==="Remove").click(),true)`,
      );
      await poll(async () => (await api.getComputers()).desktops[0]?.folders.length === 0);
      expect(daemon.folders).toHaveLength(1);
      await daemon.connect(servers.webUrl);
      await poll(async () => daemon.folders.length === 0);
      expect((await api.getComputers()).desktops[0]?.folders).toEqual([]);

      if (profile) {
        const folder = join(profile, "Reports");
        mkdirSync(folder);
        const local = await surface.js<string>(
          'window.__TAURI_INTERNALS__.invoke("bridge_pair_start",{method:"auto"}).then(s=>s.desktopId)',
        );
        const desktop = async () => (await api.getComputers()).desktops.find((d) => d.id === local);
        await poll(async () => (await desktop())?.canRequestFolder);
        await api.desktopFolder(local, { action: "request", path: folder, surface: "web" });
        await until(surface, 'document.body.innerText.includes("Allow this folder?")', 15000);
        expect((await desktop())?.folders).toEqual([]);
        expect(await surface.js<boolean>(`document.body.innerText.includes(${JSON.stringify(folder)})`)).toBe(true);
        await capture(surface, "allow-" + width);
        await surface.js(
          `([...document.querySelectorAll('[role=dialog] button,[role=alertdialog] button')].find(b=>b.textContent.trim()==="Allow").click(),true)`,
        );
        await poll(async () => (await desktop())?.folders.some((f) => f.path === folder));
      }
    } finally {
      await surface?.close();
      if (profile) rmSync(profile, { recursive: true, force: true });
      daemon.close();
      studio.close();
    }
  },
  120000,
);
