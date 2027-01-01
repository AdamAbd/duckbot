import { FakeDaemon } from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";
import { startM3Servers } from "./m3-servers";
import { openDesktopWindow, openChrome } from "./measure/surface";
import { until } from "./measure/tasks";
import { SAMPLE } from "./screens/sample";
import { COS, PASSWORD, Studio, until as poll } from "./screens/studio";

it("shows the sleep time, a wake and an unexplained disconnection", async () => {
  const servers = await startM3Servers({ webPort: 3678, emulatePort: 4678, fakePort: 4679, instaboxPort: 4693 });
  const studio = new Studio(servers, []);
  const daemon = new FakeDaemon({ name: "Office Linux", platform: "linux" });
  const { api } = studio;
  try {
    await studio.signUp();
    await studio.seedBots();
    const { code, pairingId } = await daemon.startPairing(servers.webUrl);
    await api.confirmDesktopPairing(code);
    const id = await daemon.pollPairing(servers.webUrl, pairingId);
    const presence = async () => (await api.getComputers()).desktops.find((d) => d.id === id)?.presence;
    await daemon.connect(servers.webUrl);
    daemon.presence("asleep");
    await poll(async () => (await presence()) === "asleep");
    daemon.close();
    await poll(async () => daemon.closes.length > 0);
    const app = process.env["COMPUTER_DESKTOP_APP"];
    const size = { width: 900, height: 900 };
    const surface = app ? await openDesktopWindow(app, servers.webUrl, size) : await openChrome(servers.webUrl, size);
    try {
      await surface.signOut();
      await until(surface, '!!document.querySelector("input[type=password]")');
      await surface.type("input[type=email]", SAMPLE.email);
      await surface.type("input[type=password]", PASSWORD);
      await surface.enter();
      await until(surface, "!!document.querySelector('[contenteditable=\"true\"]')");
      const settings = "/chat/" + COS + "?settings=computers";
      await surface.go(settings);
      await until(surface, String.raw`/Asleep since .*\d\d:\d\d/.test(document.body.innerText)`);
      await daemon.connect(servers.webUrl);
      await surface.go(settings + "&desktop=" + id);
      await until(surface, 'document.body.innerText.includes("Online now")', 20_000);
      expect(await surface.js('document.body.innerText.includes("Linux")')).toBe(true);
      daemon.close();
      await poll(async () => (await presence()) === "offline");
      await surface.go(settings);
      await until(surface, String.raw`/Offline since .*\d\d:\d\d/.test(document.body.innerText)`, 20_000);
      expect(await surface.js('document.body.innerText.includes("Asleep since")')).toBe(false);
      await surface.go(settings + "&desktop=" + id);
      await until(surface, String.raw`/Offline since .*\d\d:\d\d/.test(document.body.innerText)`, 20_000);
      expect(await surface.js('document.body.innerText.includes("Online now")')).toBe(false);
    } finally {
      await surface.close();
    }
  } finally {
    daemon.close();
    studio.close();
  }
});
