import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDaemon } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openChrome, openDesktopWindow, type SurfaceDriver } from "./measure/surface";
import { until } from "./measure/tasks";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";
import { SAMPLE } from "./screens/sample";

const out = process.env["COMPUTER_SHOTS"];
const app = process.env["COMPUTER_DESKTOP_APP"];
let studio: Studio;
beforeAll(async () => {
  const servers = await startM3Servers({ webPort: 3675, emulatePort: 4675, fakePort: 4676, instaboxPort: 4677 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  await studio.api.saveSecret({
    name: "INSTABOX_API_KEY",
    kind: "instabox-key",
    vendor: null,
    binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
    value: "ibk_e2e_0001",
  });
  if (out) mkdirSync(out, { recursive: true });
});
afterAll(() => studio?.close());

async function capture(surface: SurfaceDriver, name: string) {
  if (!out) return;
  await surface.js("document.fonts.ready.then(()=>true)");
  await new Promise((r) => setTimeout(r, 400));
  writeFileSync(join(out, name + ".png"), Buffer.from(await surface.screenshot(), "base64"));
  expect(await surface.js("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
}

it.each(out ? (app ? [1440, 900] : [1440, 900, 390]) : [1440])(
  "shows the paired Desktop name and color in Models at %i px",
  async (width) => {
    const origin = studio.servers.webUrl;
    const size = { width, height: 900 };
    const surface = app ? await openDesktopWindow(app, origin, size) : await openChrome(origin, size);
    const daemon = new FakeDaemon({ name: "Office" });
    const { api } = studio;
    const settings = "/chat/" + COS + "?settings=";
    const click = async (label: string) => {
      const button = `[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)})`;
      await until(surface, `!!${button}`);
      await surface.js(`(${button}.click(),true)`);
    };
    try {
      await surface.signOut();
      await until(surface, '!!document.querySelector("input[type=password]")');
      await surface.type("input[type=email]", SAMPLE.email);
      await surface.type("input[type=password]", PASSWORD);
      await surface.enter();
      await until(surface, "!!document.querySelector('[contenteditable=\"true\"]')");
      if (!(await api.getComputers()).computer.computer) {
        await surface.go(settings + "computers");
        await click("Create Computer");
        await until(surface, '!!document.querySelector("#computer-name")', 15000);
        await capture(surface, "cloud-" + width);
        await click("Save");
        await until(surface, '!document.querySelector("#computer-name")');
      }
      const cloud = (await api.getComputers()).computer.computer!;
      const { code, pairingId } = await daemon.startPairing(origin);
      if (app) {
        // Desktop shows a local Pair button. The fake daemon pairs through the same account.
        const paired = await api.confirmDesktopPairing(code);
        await surface.go(settings + "computers&desktop=" + paired.desktop.id);
        const pencil = 'button[aria-label="Name and color"]';
        await until(surface, `!!document.querySelector('${pencil}')`);
        await surface.js(`(document.querySelector('${pencil}').click(),true)`);
      } else {
        await surface.go(settings + "computers&pair=desktop");
        const field = '[data-slot="pairing-code"] input';
        await until(surface, `!!document.querySelector('${field}')`);
        expect(
          await surface.js(`getComputedStyle(document.querySelector('[data-slot="input-otp-slot"]')).fontWeight`),
        ).toBe("500");
        await surface.type(field, code);
        await click("Pair");
      }
      const id = await daemon.pollPairing(origin, pairingId);
      await until(surface, '!!document.querySelector("#computer-name")', 15000);
      await daemon.connect(origin);
      await api.detectDesktopAgents(id);
      const violet = 'button[aria-label="Violet"]';
      expect(await surface.js(`document.querySelector('${violet}').getAttribute("aria-pressed")`)).toBe("false");
      await surface.js(`(document.querySelector('${violet}').click(),true)`);
      await until(surface, `document.body.innerText.includes(${JSON.stringify(cloud.name + " uses this color too.")})`);
      await capture(surface, "shared-" + width);
      const name = "Studio " + width;
      await surface.js('(document.querySelector("#computer-name").select(),true)');
      await surface.type("#computer-name", name);
      await surface.js(`(document.querySelector('button[aria-label="Pink"]').click(),true)`);
      await click("Save");
      await poll(async () =>
        (await api.getComputers()).desktops.some((d) => d.id === id && d.name === name && d.color === "pink"),
      );
      await until(surface, '!document.querySelector("#computer-name")');
      await capture(surface, "details-" + width);
      await surface.go(settings + "models");
      await until(
        surface,
        `[...document.querySelectorAll('[data-slot="computer-label"]')].some(el=>el.innerText.includes('${name}')&&el.querySelector('[data-color="pink"]'))`,
        15000,
      );
      await surface.js(
        `([...document.querySelectorAll('[data-slot="computer-label"]')].find(el=>el.innerText.includes('${name}')).scrollIntoView({block:'center'}),true)`,
      );
      await capture(surface, "models-" + width);
    } finally {
      daemon.close();
      await surface.close();
    }
  },
);
