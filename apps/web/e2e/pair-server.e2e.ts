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

const out = process.env["PAIR_SHOTS"];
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
          `[...document.querySelectorAll('[role=dialog],[role=alertdialog],h2,button')].filter(e=>e.offsetWidth).map(e=>{const s=getComputedStyle(e);return [e.tagName,e.getBoundingClientRect().toJSON(),s.fontSize,s.fontWeight,s.color,s.padding,s.borderRadius,s.gap]})`,
        ),
      ),
    );
  }
}

it.each(out ? [1440, 390] : [1440])(
  "pairs a Linux server from Add a desktop at %i px",
  async (width) => {
    const servers = await startM3Servers({ webPort: 3679, emulatePort: 4679, fakePort: 4680, instaboxPort: 4681 });
    const studio = new Studio(servers, []);
    const daemon = new FakeDaemon({ protocol: 2, platform: "linux", name: "build-01", folders: [] });
    const existing = new FakeDaemon();
    const profile = app ? mkdtempSync(join(tmpdir(), "duckbot-pair-")) : undefined;
    let surface: SurfaceDriver | undefined;
    try {
      await studio.signUp();
      await studio.seedBots();
      const { api } = studio;
      const first = await existing.startPairing(servers.webUrl);
      const attempts = await Promise.allSettled([
        api.confirmDesktopPairing(first.code),
        api.confirmDesktopPairing(first.code),
      ]);
      expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(attempts.find((result) => result.status === "rejected")?.reason).toMatchObject({ code: "invalid_code" });
      const { code, pairingId } = await daemon.startPairing(servers.webUrl);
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
      await surface.go("/chat/" + COS + "?settings=computers");
      const click = async (name: string) => {
        const button = `[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith(${JSON.stringify(name)}))`;
        await until(surface!, `!!${button}`);
        await surface!.js(`(${button}.click(),true)`);
      };
      await click("Add a desktop");
      await until(surface, 'document.body.innerText.includes("For a server with no screen")');
      await capture(surface, "F9-" + width);
      await click("Set up");
      const field = '[data-slot="pairing-code"] input';
      await until(surface, `!!document.querySelector('${field}')`);
      await until(surface, 'document.body.innerText.includes("npx duckbot pair")');
      await capture(surface, "F2-" + width);
      await surface.type(field, code);
      if (out) {
        await surface.js(`(()=>{const send=window.fetch;window.fetch=async(...a)=>{
          if(String(a[0]?.url??a[0]).includes("/pairing/confirm")){
            window.fetch=send;await new Promise(r=>setTimeout(r,3500))
          }return send(...a)};return true})()`);
      }
      await surface.js(`([...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Pair").click(),true)`);
      if (out) {
        await until(surface, 'document.body.innerText.includes("Pairing…")');
        await capture(surface, "F2B-" + width);
      }
      const id = await daemon.pollPairing(servers.webUrl, pairingId);
      await daemon.connect(servers.webUrl);
      await poll(async () => (await api.getComputers()).desktops.some((d) => d.id === id && d.presence === "online"));
      expect((await api.getComputers()).desktops.find((d) => d.id === id)).toMatchObject({
        name: "build-01",
        platform: "linux",
        folders: [],
      });
      await until(surface, '!!document.querySelector("#computer-name")');
    } finally {
      existing.close();
      await surface?.close();
      if (profile) rmSync(profile, { recursive: true, force: true });
      daemon.close();
      studio.close();
    }
  },
  120000,
);
