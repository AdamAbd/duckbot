import { accountPictureKey, accountPictureRecord } from "@duckbot/domain";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  bytesOf,
  hasPlace,
  jpegSample,
  pngSample,
  webpSample,
} from "../../../../packages/domain/src/testing/picture-samples";
import { testD1 } from "./test-d1";

/** The routes of the account picture (#222) with the real statements and D1 migrations on `node:sqlite`. */
interface Stored {
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
}
const h = vi.hoisted(() => ({
  userId: "user_1" as string | null,
  files: new Map<string, Stored>(),
  failPut: false,
  failDelete: false,
  plan: vi.fn(async () => undefined),
  log: [] as string[],
  env: { DB: null as unknown, R2: null as unknown },
}));
vi.mock("./env", () => ({ env: h.env, isDevelopment: () => true }));
vi.mock("./auth", () => ({ getSession: () => (h.userId ? { userId: h.userId, user: { id: h.userId } } : null) }));
vi.mock("./bots", () => ({
  NotFoundError: class extends Error {},
  hubStub: async () => ({ planPictureCleanup: h.plan }),
}));
vi.mock("@duckbot/harness", () => ({
  errorFields: () => ({}),
  logEvent: (_level: string, event: string) => h.log.push(event),
  RPC_ERROR: /^\[(\w+)\] (.*)$/,
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));
h.env.R2 = {
  put: async (key: string, bytes: Uint8Array<ArrayBuffer>, options: { httpMetadata: { contentType: string } }) => {
    if (h.failPut) throw new Error("R2 is not available");
    h.files.set(key, { bytes, type: options.httpMetadata.contentType });
  },
  get: async (key: string) => {
    const file = h.files.get(key);
    if (!file) return null;
    const { bytes, type } = file;
    return { body: new Blob([bytes]).stream(), size: bytes.length, httpMetadata: { contentType: type } };
  },
  delete: async (key: string) => {
    if (h.failDelete) throw new Error("R2 is not available");
    h.files.delete(key);
  },
};
const { d1, binding } = testD1();
h.env.DB = binding;

type Handler = (ctx: { request: Request; params: object }) => Promise<Response>;
const { Route } = await import("../routes/api/me.picture");
const { handlers } = (Route.options as unknown as { server: { handlers: Record<string, Handler> } }).server;
const URL_ = "https://duckbot.test/api/me/picture";
const send = (method: string, body?: BodyInit, headers: Record<string, string> = {}, query = "") =>
  handlers[method]!({
    request: new Request(URL_ + query, {
      method,
      headers,
      ...(body === undefined ? {} : { body, duplex: "half" }),
    } as RequestInit),
    params: {},
  });
const put = (body: BodyInit, headers?: Record<string, string>) => send("PUT", body, headers);
const get = (id: string) => send("GET", undefined, {}, `?id=${id}`);
const upload = async (body: BodyInit = pngSample()) =>
  ((await (await put(body)).json()) as { picture: string }).picture;
const image = (user = "user_1") =>
  (d1.prepare("SELECT image FROM user WHERE id = ?").get(user) as { image: string | null }).image;
const message = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;

beforeEach(() => {
  Object.assign(h, { userId: "user_1", failPut: false, failDelete: false });
  h.files.clear();
  h.log.length = 0;
  h.plan.mockReset().mockResolvedValue(undefined);
  d1.exec("DROP TRIGGER IF EXISTS fail_update");
  d1.exec("DELETE FROM user");
  for (const n of [1, 2])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1)`);
});

describe("save", () => {
  it.each([
    ["image/png", pngSample],
    ["image/jpeg", jpegSample],
    ["image/webp", webpSample],
  ])("%s goes to storage without its place, with the type from its bytes", async (type, sample) => {
    const res = await put(sample(), { "content-type": "text/html" });
    expect(res.status).toBe(200);
    const { picture } = (await res.json()) as { picture: string };
    const stored = h.files.get(accountPictureKey("user_1", picture))!;
    expect(stored.type).toBe(type);
    expect(hasPlace(sample())).toBe(true);
    expect(hasPlace(stored.bytes)).toBe(false);
    expect(image()).toBe(accountPictureRecord(picture));
  });

  it("refuses another type and a file that is too large, and saves nothing", async () => {
    const before = await upload();
    const writes = h.plan.mock.calls.length;
    for (const body of ["GIF89a", "<svg xmlns='http://www.w3.org/2000/svg'/>", ""]) {
      const res = await put(body, { "content-type": "image/png" });
      expect([res.status, await message(res)]).toEqual([400, "Use a PNG, JPEG, or WebP picture."]);
    }
    const large = await put(new Uint8Array(5 * 1024 * 1024 + 1));
    expect([large.status, await message(large)]).toEqual([400, "Use a picture of 5 MB or less."]);
    expect(h.plan).toHaveBeenCalledTimes(writes);
    expect([...h.files.keys()]).toEqual([accountPictureKey("user_1", before)]);
    expect(image()).toBe(accountPictureRecord(before));
  });

  it("stops an upload without a length at the limit", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    expect((await put(endless)).status).toBe(400);
    expect(sent).toBeLessThan(10);
  });
});

describe("replace and remove", () => {
  it("deletes the old file", async () => {
    const first = await upload();
    const second = await upload(jpegSample());
    expect(second).not.toBe(first);
    expect([...h.files.keys()]).toEqual([accountPictureKey("user_1", second)]);
    expect((await get(first)).status).toBe(404);
    expect(await (await send("DELETE")).json()).toEqual({ picture: null });
    expect(h.files.size).toBe(0);
    expect(image()).toBeNull();
  });

  it("two changes at the same time leave one file", async () => {
    await upload();
    await Promise.all([upload(), upload(jpegSample()), upload(webpSample())]);
    expect(h.files.size).toBe(1);
    expect([...h.files.keys()][0]).toBe(accountPictureKey("user_1", image()!.replace("picture:", "")));
  });

  it("a failure at each step keeps the old picture", async () => {
    const old = await upload();
    const works = async () => {
      expect(image()).toBe(accountPictureRecord(old));
      expect((await get(old)).status).toBe(200);
    };
    h.plan.mockRejectedValueOnce(new Error("The hub is not available"));
    expect((await put(pngSample())).status).toBe(500);
    await works();
    h.failPut = true;
    expect((await put(pngSample())).status).toBe(500);
    await works();
    h.failPut = false;
    d1.exec("CREATE TRIGGER fail_update BEFORE UPDATE ON user BEGIN SELECT RAISE(ABORT, 'no'); END");
    expect((await put(pngSample())).status).toBe(500);
    expect((await send("DELETE")).status).toBe(500);
    await works();
    // The alarm came before the file, so it deletes the new file that has no use now.
    expect(h.files.size).toBe(2);
  });

  it("the new picture shows when the old file cannot be deleted, and an alarm is there for it", async () => {
    await upload();
    h.failDelete = true;
    h.plan.mockClear();
    const next = await upload();
    expect((await get(next)).status).toBe(200);
    expect(h.plan).toHaveBeenCalledOnce();
    expect(h.log).toContain("account_picture.delete_failed");
  });

  it("replaces the address that Google saved", async () => {
    d1.exec("UPDATE user SET image = 'https://pictures.example/a.png'");
    const id = await upload();
    expect(image()).toBe(accountPictureRecord(id));
  });
});

describe("read", () => {
  it("only the User gets it, with safe headers", async () => {
    const id = await upload();
    const res = await get(id);
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    expect(new Uint8Array(await res.arrayBuffer())[0]).toBe(0x89);

    h.userId = "user_2";
    const [theirs, unknown] = [await get(id), await get(crypto.randomUUID())];
    // The same answer for a picture that exists and for one that does not.
    expect([theirs.status, await theirs.text()]).toEqual([unknown.status, await unknown.text()]);
    expect(theirs.status).toBe(404);
    d1.prepare("UPDATE user SET image = ? WHERE id = 'user_2'").run(accountPictureRecord(id));
    expect((await get(id)).status).toBe(404);

    h.userId = null;
    for (const res of [await get(id), await put(bytesOf(pngSample())), await send("DELETE")])
      expect(res.status).toBe(401);
    expect(h.files.size).toBe(1);
  });
});
