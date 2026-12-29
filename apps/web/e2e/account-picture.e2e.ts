import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { hasPlace, jpegPlace } from "../../../packages/domain/src/testing/picture-samples";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * The account picture (#222) in the real Worker, D1, R2 and two browsers. Chrome makes the pictures, so each one is a
 * real file. `account-picture.test.ts` has the failures and the race conditions.
 */
const SHOTS = process.env["PICTURE_SHOTS"] ?? join(homedir(), ".cache/duckbot/proof/account-picture");
const BOT = "chief-of-staff";
const EMAIL = `picture-${crypto.randomUUID()}@example.test`;
const PASSWORD = "password-e2e-1";
let servers: Servers;
let mine: Browser;
/** A second window of the same User, in another browser. */
let other: Browser;
let desktop: ApiClient;
let stranger: ApiClient;

const bearer = (): ApiClient => {
  let token: string | null = null;
  return createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", "tauri://localhost");
      return fetch(input, { ...init, headers });
    },
  });
};
const ACCOUNT = `/chat/${BOT}?settings=account`;
const signIn = (b: Browser) => {
  b.open(`${servers.webUrl}/sign-in`);
  b.fill("input[name=email]", EMAIL);
  b.fill("input[name=password]", PASSWORD);
  b.clickButton("Sign in");
  b.waitFor(`location.pathname.startsWith("/chat")`);
};
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** A real 60 × 40 file from the canvas of Chrome. The left half is red, and the right half is blue. */
const CANVAS = (type: string) => `(async () => {
  const c = Object.assign(document.createElement("canvas"), { width: 60, height: 40 });
  const g = c.getContext("2d");
  g.fillStyle = "#f00"; g.fillRect(0, 0, 30, 40);
  g.fillStyle = "#00f"; g.fillRect(30, 0, 30, 40);
  const blob = await new Promise((done) => c.toBlob(done, "${type}", 1));
  return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
})()`;
const makePicture = (type: string) => Buffer.from(mine.js<string>(CANVAS(type)), "base64");
/** Select a file in the dialog, as the file window of the system does. */
const select = (b: Browser, bytes: Uint8Array, name: string, type: string) =>
  b.waitFor(`(() => {
    const input = document.querySelector('input[aria-label="Picture file"]');
    if (!input) return false;
    const files = new DataTransfer();
    const bytes = Uint8Array.from(atob("${Buffer.from(bytes).toString("base64")}"), (c) => c.charCodeAt(0));
    files.items.add(new File([bytes], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
/** The size and the color at the top left of the picture in the sidebar. `null`: the initials show. */
const inSidebar = (b: Browser) =>
  b.js<{ width: number; height: number; color: string } | null>(`(async () => {
    const img = document.querySelector('[aria-label="Account menu"] img');
    if (!img || !img.complete || !img.naturalWidth) return null;
    const c = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const [r, , blue] = g.getImageData(3, 3, 1, 1).data;
    return { width: img.naturalWidth, height: img.naturalHeight, color: r > blue ? "red" : "blue" };
  })()`);
const HAS_PICTURE = `document.querySelector('[aria-label="Account menu"] img')?.naturalWidth > 0`;
const NO_PICTURE = `!!document.querySelector('[aria-label="Account menu"]') && !document.querySelector('[aria-label="Account menu"] img')`;
const DIALOG_CLOSED = `location.search === "?settings=account"`;

beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3187, emulatePort: 4187, fakePort: 4287 });
  desktop = bearer();
  stranger = bearer();
  await desktop.signUpEmail({ name: "Alex Adams", email: EMAIL, password: PASSWORD });
  await stranger.signUpEmail({ name: "Sam Lee", email: `other-${EMAIL}`, password: PASSWORD });
  mine = openBrowser(`picture-mine-${process.pid}`);
  other = openBrowser(`picture-other-${process.pid}`);
});
afterAll(() => {
  mine?.close();
  other?.close();
  servers?.stop();
});

it("saves a JPEG without its place, and shows it upright after a reload and on the other Surfaces", async () => {
  signIn(mine);
  signIn(other);
  mine.open(servers.webUrl + ACCOUNT);
  mine.clickButton("Edit name and picture");
  mine.waitFor(`location.search.includes("edit=name")`);
  // Orientation 6: the camera was on its side, so 60 × 40 shows as 40 × 60 with red at the top.
  const picture = Buffer.concat([jpegPlace(6), makePicture("image/jpeg").subarray(2)]);
  expect(hasPlace(picture)).toBe(true);
  select(mine, picture, "me.jpg", "image/jpeg");
  mine.waitFor(`document.querySelector('[data-slot="picture-field"] img')?.naturalWidth > 0`);
  mine.screenshot(join(SHOTS, "dialog.png"));
  mine.clickButton("Save");
  mine.waitFor(DIALOG_CLOSED);
  mine.waitFor(HAS_PICTURE);
  mine.screenshot(join(SHOTS, "account.png"));
  mine.open(servers.webUrl + ACCOUNT);
  mine.waitFor(HAS_PICTURE);
  expect(inSidebar(mine)).toEqual({ width: 40, height: 60, color: "red" });

  // The other window reads the account when the User comes back to it, but not if its last read is less than 5 s old.
  other.waitFor(`(window.dispatchEvent(new Event("focus")), ${HAS_PICTURE})`);

  const id = (await desktop.me()).user.picture!;
  const saved = await desktop.accountPicture(id);
  expect(saved.type).toBe("image/jpeg");
  expect(hasPlace(await bytesOf(saved))).toBe(false);
});

it("only the User gets the picture", async () => {
  const id = (await desktop.me()).user.picture!;
  expect((await stranger.me()).user.picture).toBeNull();
  await expect(stranger.accountPicture(id)).rejects.toMatchObject({ status: 404 });
  const res = await fetch(`${servers.webUrl}/api/me/picture?id=${id}`);
  expect(res.status).toBe(401);
  expect(await res.text()).not.toContain(id);
});

it("a wrong type shows the reason, and the old picture stays", async () => {
  const before = (await desktop.me()).user.picture;
  mine.open(`${servers.webUrl}${ACCOUNT}&edit=name`);
  // The name and the type say PNG. Only the server sees that the bytes do not.
  select(mine, Buffer.from("GIF89a"), "me.png", "image/png");
  mine.clickButton("Save");
  mine.waitText("Use a PNG, JPEG, or WebP picture.");
  expect((await desktop.me()).user.picture).toBe(before);
});

it("replaces it with a WebP and a PNG, and the old file is gone", async () => {
  for (const type of ["image/webp", "image/png"]) {
    const old = (await desktop.me()).user.picture!;
    const { picture } = await desktop.setAccountPicture(new Blob([makePicture(type)], { type }));
    expect(picture).not.toBe(old);
    await expect(desktop.accountPicture(old)).rejects.toMatchObject({ status: 404 });
    expect((await desktop.accountPicture(picture!)).type).toBe(type);
    mine.open(servers.webUrl + ACCOUNT);
    mine.waitFor(HAS_PICTURE);
    expect(inSidebar(mine)).toEqual({ width: 60, height: 40, color: "red" });
  }
});

it("removes it, and the initials show", async () => {
  mine.open(`${servers.webUrl}${ACCOUNT}&edit=name`);
  mine.clickButton("Remove");
  mine.clickButton("Save");
  mine.waitFor(DIALOG_CLOSED);
  mine.waitFor(NO_PICTURE);
  expect((await desktop.me()).user.picture).toBeNull();
  mine.open(servers.webUrl + ACCOUNT);
  mine.waitFor(NO_PICTURE);
});
