import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { changeD1, startServers, type Servers } from "./servers";

/**
 * `Download your data` (#227) in the real Worker, the real Durable Objects with their alarms, D1, and R2 of the dev
 * server. The harness tests have the failures and all stores.
 */
const SHOTS = process.env["DATA_DOWNLOAD_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/data-download");
const BOT = "chief-of-staff";
const EMAIL = `download-${crypto.randomUUID()}@example.test`;
const PASSWORD = "password-e2e-1";
const CANARY = `vault-canary-${crypto.randomUUID()}`;
let servers: Servers;
let b: Browser;
let user: ApiClient;
let token: string | null = null;

const client = (get: () => string | null, set: (token: string | null) => void) =>
  createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: get, onToken: set },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
const file = (id: string, bearer = token) =>
  fetch(user.dataDownloadUrl(id), { headers: { authorization: `Bearer ${bearer}` } });

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3188, emulatePort: 4188, fakePort: 4288 });
  user = client(
    () => token,
    (t) => (token = t),
  );
  await user.signUpEmail({ name: "Alex Adams", email: EMAIL, password: PASSWORD });
  await user.saveSecret({
    name: "CANARY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.example.com", header: "authorization", scheme: "Bearer " },
    value: CANARY,
    backend: "built-in",
  });
  await user.addLongTerm(BOT, `The User likes ducks. ${CANARY}`);
  await user.createTask({ bot: BOT, title: "Water the plants" });
  b = openBrowser(`data-download-${process.pid}`);
  b.open(`${servers.webUrl}/sign-in`);
  b.fill("input[name=email]", EMAIL);
  b.fill("input[name=password]", PASSWORD);
  b.clickButton("Sign in");
  b.waitFor(`location.pathname.startsWith("/chat")`);
});
afterAll(() => {
  b?.close();
  servers?.stop();
});

it("prepares the file in the background, and tells it in a Toast and in Desk", async () => {
  b.open(`${servers.webUrl}/chat/${BOT}?settings=account`);
  b.waitText("Chats, Memory, Tasks and files");
  b.screenshot(join(SHOTS, "account.png"));
  b.js(`[...document.querySelectorAll("button")].find((x) => x.textContent.startsWith("Download your data")).click()`);
  b.waitText("Secrets are never in the file.");
  b.screenshot(join(SHOTS, "form.png"));
  b.clickButton("Prepare file");
  // A small account can be ready before the next picture.
  b.waitFor(`/Preparing your file|You can download it for 7 days/.test(document.body.innerText)`);
  b.screenshot(join(SHOTS, "preparing.png"));
  b.waitText("You can download it for 7 days.");
  b.screenshot(join(SHOTS, "ready.png"));

  const state = await user.getDataDownload();
  if (state.status !== "ready") throw new Error(`The file is ${state.status}`);
  const response = await file(state.id);
  expect(response.headers.get("content-type")).toBe("application/zip");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes).toHaveLength(state.size);
  const read = (name: string) =>
    execFileSync(
      "python3",
      [
        "-I",
        "-c",
        "import sys,io,zipfile;z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));assert z.testzip() is None;sys.stdout.write('\\n'.join(z.read(n).decode('utf8','replace') for n in z.namelist() if n.startswith(sys.argv[1])))",
        name,
      ],
      { input: bytes, encoding: "utf8", maxBuffer: 1024 ** 3 },
    );
  expect(JSON.parse(read(`bots/${BOT}/tasks.json`))).toMatchObject([{ title: "Water the plants" }]);
  expect(read(`bots/${BOT}/memory/long-term.json`)).toContain("The User likes ducks. [");
  const everything = read("");
  expect(everything).not.toContain(CANARY);
  expect(everything).not.toContain(token!.split(".")[0]);

  b.open(`${servers.webUrl}/desk`);
  b.waitText("Your file is ready");
  expect(b.js(`[...document.querySelectorAll("button")].filter((x) => x.textContent === "Download").length`)).toBe(1);
  b.screenshot(join(SHOTS, "desk.png"));
});

it("gives the file to nobody else, and asks `Confirm it's you` after one day", async () => {
  const state = await user.getDataDownload();
  if (state.status !== "ready") throw new Error("Not ready");
  let theirs: string | null = null;
  const other = client(
    () => theirs,
    (t) => (theirs = t),
  );
  await other.signUpEmail({ name: "Sam", email: `other-${crypto.randomUUID()}@example.test`, password: PASSWORD });
  expect((await file(state.id, theirs)).status).toBe(404);
  expect((await file(state.id, "nobody")).status).toBe(401);

  changeD1(servers.stateDir, "UPDATE session SET created_at = created_at - 172800000");
  expect((await file(state.id)).status).toBe(403);
  await expect(user.startDataDownload()).rejects.toMatchObject({ status: 403 });
  b.open(`${servers.webUrl}/chat/${BOT}?settings=account&data=download`);
  b.waitText("You can download it until");
  b.clickButton("Prepare a new file");
  b.fill("#confirm-password", PASSWORD);
  b.screenshot(join(SHOTS, "confirm.png"));
  // The chat behind the dialog can have the same button.
  b.clickButton("Continue", { last: true });
  b.waitText("You can download it for 7 days.");
  // The new file replaced the old one.
  expect((await user.getDataDownload()) as { id?: string }).not.toMatchObject({ id: state.id });
});

it("ends the work with `Stop`, and Desk does not offer a file", async () => {
  // Each file is one step, so the work is longer than one request. A click would be too late for this account.
  for (let i = 0; i < 40; i += 1)
    await user.uploadChatFile(BOT, { name: `note-${i}.txt`, mime: "text/plain", size: 4, data: btoa("note") });
  const stopped = b.js<{ status: string }>(`await (async () => {
    const url = "/api/me/data-download";
    const { id } = await (await fetch(url, { method: "POST" })).json();
    return (await fetch(url + "?id=" + id, { method: "DELETE" })).json();
  })()`);
  expect(stopped).toEqual({ status: "none" });
  b.open(`${servers.webUrl}/desk`);
  b.waitText("Desk");
  expect(b.js("document.body.innerText")).not.toContain("Your file is ready");
});
