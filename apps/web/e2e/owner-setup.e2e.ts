import { createHash } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { changeD1, startServers } from "./servers";

const shots = process.env["OWNER_SHOTS"];
function capture(b: Browser, name: string) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const width of [1440, 390]) {
    b.resize(width, width === 1440 ? 900 : 844);
    for (const theme of ["light", "dark"]) {
      b.js(
        `(document.documentElement.classList.toggle("dark",${theme === "dark"}),document.fonts.ready.then(()=>new Promise(r=>setTimeout(()=>r(true),220))))`,
      );
      expect(b.js("document.documentElement.scrollWidth<=innerWidth")).toBe(true);
      b.screenshot(join(shots, `${name}-${width}-${theme}.png`));
    }
  }
  b.resize(1440, 900);
}

it("keeps hosted registration and refuses setup", async () => {
  const server = await startServers({ webPort: 3894, fakePort: 4894 });
  try {
    for (const path of ["/setup", "/api/setup"]) expect((await fetch(server.webUrl + path)).status).toBe(404);
    const response = await fetch(server.webUrl + "/api/auth/sign-up/email", {
      method: "POST",
      headers: { origin: server.webUrl, "content-type": "application/json" },
      body: JSON.stringify({ email: "hosted@example.com", name: "Alex", password: "example-password" }),
    });
    expect(response.ok).toBe(true);
  } finally {
    server.stop();
  }
});

it("claims one server, adds a Model key and recovers the same account", async () => {
  const server = await startServers({
    webPort: 3895,
    fakePort: 4895,
    env: { DUCKBOT_INSTALLATION: "owner-test", OWNER_SETUP: "pending" },
  });
  const b = openBrowser("owner-" + process.pid);
  try {
    const { stateDir, webUrl } = server;
    const code = "test-only-code";
    const hash = createHash("sha256").update(code).digest("hex");
    for (const f of readdirSync(stateDir, { recursive: true, withFileTypes: true })) {
      if (!f.isFile() || !f.name.endsWith(".sqlite")) continue;
      const database = new DatabaseSync(join(f.parentPath, f.name));
      if (database.prepare("SELECT 1 FROM sqlite_master WHERE name='session'").get()) {
        database.exec(
          "CREATE TABLE owner_setup(id INTEGER PRIMARY KEY CHECK(id=1),code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts_left INTEGER NOT NULL,used_at INTEGER)",
        );
        database.prepare("INSERT INTO owner_setup VALUES(1,?,unixepoch()+900,5,NULL)").run(hash);
      }
      database.close();
    }
    const rotate = () =>
      changeD1(stateDir, "UPDATE owner_setup SET attempts_left=5,expires_at=unixepoch()+900,code_hash=?", hash);
    const blocked = async () => {
      for (const path of [
        "sign-up/email",
        "sign-in/social",
        "link-social",
        "desktop/start?provider=github&state=sample-state",
        "desktop/start?provider=google&state=sample-state",
        "desktop/finish?state=sample-state",
        "desktop/exchange",
        "organization/accept-invitation",
        "device/code",
      ]) {
        const response = await fetch(webUrl + "/api/auth/" + path, {
          method: path.includes("?") ? "GET" : "POST",
          redirect: "manual",
          headers: { "content-type": "application/json", origin: webUrl },
          body:
            path === "desktop/exchange"
              ? JSON.stringify({ code: "x".repeat(32) })
              : path.includes("?")
                ? undefined
                : JSON.stringify({
                    email: "other@example.com",
                    name: "Other",
                    password: "example-password",
                    provider: "github",
                  }),
        });
        expect(response.status, path).toBeGreaterThanOrEqual(400);
      }
    };
    await blocked();
    b.open(webUrl + "/setup");
    b.waitText("Set up your server", 60000);
    capture(b, "first");
    b.fill("input[name=code]", "wrong-code");
    b.fill("input[name=email]", "owner@example.com");
    b.fill("input[name=password]", "example-password");
    if (shots) {
      b.js(
        "(()=>{const real=window.fetch; window.fetch=(...args)=>new Promise((resolve,reject)=>{window.failSetup=()=>{window.fetch=real; reject(new Error('offline'))}});return true})()",
      );
      b.clickButton("Continue");
      b.waitText("Checking…");
      capture(b, "loading");
      b.js("(window.failSetup(),true)");
      b.waitText("Check your connection");
      capture(b, "network");
    }
    b.clickButton("Continue");
    b.waitText("This code no longer works");
    capture(b, "wrong");
    b.fill("input[name=code]", code);
    changeD1(stateDir, "UPDATE owner_setup SET expires_at=1");
    b.clickButton("Continue");
    b.waitText("This code no longer works");
    capture(b, "old");
    changeD1(stateDir, "UPDATE owner_setup SET expires_at=unixepoch()+900,attempts_left=0");
    b.fill("input[name=code]", "wrong-code");
    b.clickButton("Continue");
    b.waitText("Too many attempts");
    capture(b, "limited");
    b.fill("input[name=code]", code);
    rotate();
    b.clickButton("Continue");
    b.waitText("Your server is ready", 30000);
    capture(b, "ready");
    await blocked();
    b.click('a[href="/chat/chief-of-staff"]');
    b.waitText("Which model key do you have?", 30000);
    b.click('[role=radio][aria-label="OpenAI"]');
    b.clickButton("Continue");
    b.waitText("Add your OpenAI key");
    const canary = "sk-test-only-" + crypto.randomUUID();
    b.fill('input[placeholder="Paste key"]', canary);
    b.clickButton("Save");
    b.waitText("Model key saved");
    expect(b.js('fetch("/api/bots/chief-of-staff/messages").then(r=>r.text())')).not.toContain(canary);
    expect(b.js("document.documentElement.outerHTML")).not.toContain(canary);
    b.open(webUrl + "/setup");
    b.waitText("This server already has an owner");
    capture(b, "registered");
    b.fill("input[name=code]", code);
    b.fill("input[name=password]", "example-new-password");
    b.clickButton("Set password");
    b.waitText("This code no longer works");
    capture(b, "used");
    rotate();
    b.clickButton("Set password");
    b.waitText("Password changed");
    expect(b.js('fetch("/api/me").then(r=>r.status)')).toBe(401);
    b.clickButton("Sign in");
    b.waitText("npx duckbot code");
    expect(b.js("document.body.innerText")).not.toMatch(/Google|GitHub|Sign up/);
    b.fill("input[name=email]", "owner@example.com");
    b.fill("input[name=password]", "example-new-password");
    b.clickButton("Sign in");
    b.waitFor('location.pathname==="/chat/chief-of-staff"', 30000);
  } finally {
    b.close();
    server.stop();
  }
}, 240000);
