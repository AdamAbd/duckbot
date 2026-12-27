import { ApiError, type UploadOptions } from "@duckbot/data";
import type { ChatFile } from "@duckbot/domain";
import { describe, expect, it, vi } from "vite-plus/test";
import { ChatUploads, totalPercent, uploadPercent } from "./chat-uploads";

const ID = "00000000-0000-4000-8000-000000000001";
const FILE: ChatFile = { id: ID, name: "a.txt", mime: "text/plain", size: 2 };
const source = { name: "a.txt", size: 2, type: "text/plain", readBase64: async () => "b2s=" };
const flush = () => new Promise((resolve) => setTimeout(resolve));

function setup() {
  const sent: string[] = [];
  const requests: Array<{ options: UploadOptions; resolve: () => void; reject: (error: Error) => void }> = [];
  const uploadChatFile = vi.fn(
    (_bot: string, body: { id?: string }, options: UploadOptions = {}) =>
      new Promise<ChatFile>((resolve, reject) => {
        requests.push({ options, resolve: () => resolve({ ...FILE, id: body.id! }), reject });
      }),
  );
  const removeChatFile = vi.fn(async () => ({ ok: true as const }));
  const uploads = new ChatUploads({ uploadChatFile, removeChatFile } as never, "bot");
  uploads.onReady(() => {
    const message = uploads.release();
    if (message) sent.push([message.text, ...message.files.map((f) => f.id)].join(" "));
  });
  return { uploads, sent, uploadChatFile, removeChatFile, requests, status: () => uploads.getItems()[0]?.status };
}
const lost = () => new TypeError("Network request failed");

it("counts the bytes that the platform reports, and shows no number without them", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  expect(uploadPercent(t.uploads.getItems()[0]!)).toBeUndefined();
  t.requests[0]!.options.onProgress!(31, 50);
  expect(uploadPercent(t.uploads.getItems()[0]!)).toBe(62);
  t.requests[0]!.resolve();
  await flush();
  expect(t.uploads.getItems()[0]).toMatchObject({ status: "ready", file: FILE });
});

it("starts one time when the connection returns, with the same id", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.uploads.setConnected(false);
  // At once, also when the old request does not end.
  expect(t.status()).toBe("waiting");
  expect(t.requests[0]!.options.signal!.aborted).toBe(true);
  t.requests[0]!.reject(lost());
  await flush();
  expect(t.status()).toBe("waiting");
  t.uploads.setConnected(true);
  t.uploads.setConnected(true);
  await flush();
  expect(t.uploadChatFile).toHaveBeenCalledTimes(2);
  expect(t.uploadChatFile.mock.calls.map(([, body]) => body.id)).toEqual([ID, ID]);
  // Still no answer, with a connection: only the User starts it again.
  t.requests[1]!.reject(lost());
  await flush();
  expect(t.status()).toBe("failed");
  expect(t.uploadChatFile).toHaveBeenCalledTimes(2);
});

it("waits when the request fails just before the connection is gone, but not after an old failure", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
  try {
    for (const [later, status] of [
      [1_500, "waiting"],
      [60_000, "failed"],
    ] as const) {
      now.mockReturnValue(1_000);
      const t = setup();
      t.uploads.add({ id: ID, source });
      await flush();
      t.requests[0]!.reject(lost());
      await flush();
      expect(t.status()).toBe("failed");
      now.mockReturnValue(later);
      t.uploads.setConnected(false);
      expect(t.status()).toBe(status);
    }
  } finally {
    now.mockRestore();
  }
});

it("deletes a file that the server can have without an answer", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.requests[0]!.reject(lost());
  await flush();
  t.uploads.remove(ID);
  expect(t.removeChatFile).toHaveBeenCalledExactlyOnceWith("bot", ID);
});

it("never starts a file again by itself when the server refused it", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.requests[0]!.reject(new ApiError(400, "bad_request", "No"));
  await flush();
  t.uploads.setConnected(false);
  t.uploads.setConnected(true);
  await flush();
  expect(t.status()).toBe("failed");
  expect(t.uploadChatFile).toHaveBeenCalledOnce();
  t.uploads.retry(ID);
  t.uploads.retry(ID);
  await flush();
  expect(t.uploadChatFile).toHaveBeenCalledTimes(2);
});

it("deletes a file that the User removes, and keeps the files of a sent message", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  expect(t.uploads.release()).toBeNull();
  t.uploads.remove(ID);
  expect(t.removeChatFile).not.toHaveBeenCalled();
  t.requests[0]!.resolve();
  await flush();
  expect(t.removeChatFile).toHaveBeenCalledExactlyOnceWith("bot", ID);

  t.uploads.add({ id: ID, source });
  await flush();
  t.requests[1]!.resolve();
  await flush();
  t.uploads.send({ text: "Read" });
  expect(t.sent).toEqual([`Read ${ID}`]);
  t.uploads.clear();
  expect(t.removeChatFile).toHaveBeenCalledOnce();
});

it("forgets waiting files and stops uploads at sign-out", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.uploads.close();
  expect(t.requests[0]!.options.signal!.aborted).toBe(true);
  t.requests[0]!.reject(lost());
  t.uploads.add({ id: ID, source });
  t.uploads.setConnected(false);
  t.uploads.setConnected(true);
  await flush();
  expect(t.uploads.getItems()).toEqual([]);
  expect(t.uploadChatFile).toHaveBeenCalledOnce();
  expect(t.removeChatFile).not.toHaveBeenCalled();
});

const ID_2 = "00000000-0000-4000-8000-000000000002";

describe("a message that waits for its files", () => {
  async function waiting(files = [ID]) {
    const t = setup();
    for (const id of files) t.uploads.add({ id, source });
    await flush();
    t.uploads.send({ text: "Read", kept: true });
    expect(t.uploads.isHeld()).toBe(true);
    return t;
  }

  it("goes out one time after the last upload, also after two quick clicks", async () => {
    const t = await waiting([ID, ID_2]);
    t.uploads.send({ text: "Read", kept: true });
    t.requests[0]!.resolve();
    await flush();
    expect(t.sent).toEqual([]);
    t.requests[1]!.resolve();
    await flush();
    expect(t.sent).toEqual([`Read ${ID} ${ID_2}`]);
    expect(t.uploads.isHeld()).toBe(false);
    expect(t.uploads.getClears()).toBe(1);
    expect(t.uploads.getItems()).toEqual([]);
    expect(t.removeChatFile).not.toHaveBeenCalled();
  });

  it("does not go out when the User cancels before the upload ends, and does when the upload is first", async () => {
    const cancelled = await waiting();
    cancelled.requests[0]!.resolve();
    // The answer is here, but the application did not read it yet.
    cancelled.uploads.cancel();
    await flush();
    expect(cancelled.sent).toEqual([]);
    expect(cancelled.uploads.getItems()).toMatchObject([{ id: ID, status: "ready" }]);

    const sent = await waiting();
    sent.requests[0]!.resolve();
    await flush();
    sent.uploads.cancel();
    expect(sent.sent).toHaveLength(1);
  });

  it("does not go out after a failure, also when the User uploads that file again", async () => {
    const t = await waiting([ID, ID_2]);
    t.requests[0]!.resolve();
    t.requests[1]!.reject(new ApiError(500, "internal", "No"));
    await flush();
    expect(t.uploads.isHeld()).toBe(false);
    expect(t.uploads.getItems().map((i) => i.status)).toEqual(["ready", "failed"]);
    t.uploads.send({ text: "Read", kept: true });
    expect(t.uploads.isHeld()).toBe(false);
    t.uploads.retry(ID_2);
    await flush();
    t.requests[2]!.resolve();
    await flush();
    expect(t.sent).toEqual([]);
    t.uploads.send({ text: "Read" });
    expect(t.sent).toHaveLength(1);
  });

  it.each(["signal first", "failure first"])("waits for the connection and goes out one time (%s)", async (order) => {
    const t = await waiting();
    if (order === "failure first") {
      t.requests[0]!.reject(lost());
      await flush();
      expect(t.uploads.isHeld()).toBe(false);
    }
    t.uploads.setConnected(false);
    expect(t.uploads.isHeld()).toBe(true);
    t.uploads.setConnected(true);
    await flush();
    t.requests[1]!.resolve();
    t.requests[0]!.resolve();
    await flush();
    t.uploads.setConnected(false);
    t.uploads.setConnected(true);
    expect(t.sent).toEqual([`Read ${ID}`]);
  });

  it("does not go on after a lost connection when the User changed the draft", async () => {
    const t = await waiting();
    t.requests[0]!.reject(lost());
    await flush();
    t.uploads.touch();
    t.uploads.setConnected(false);
    expect(t.uploads.isHeld()).toBe(false);
  });

  it("goes out without a file that the User removes, and not when nothing is left", async () => {
    const t = await waiting([ID, ID_2]);
    t.requests[0]!.resolve();
    await flush();
    t.uploads.remove(ID_2);
    expect(t.sent).toEqual([`Read ${ID}`]);

    const empty = setup();
    empty.uploads.add({ id: ID, source });
    await flush();
    empty.uploads.send({ text: "", kept: true });
    empty.uploads.remove(ID);
    expect(empty.sent).toEqual([]);
    expect(empty.uploads.isHeld()).toBe(false);
  });

  it("goes nowhere after sign-out", async () => {
    const t = await waiting();
    t.uploads.close();
    t.requests[0]!.resolve();
    await flush();
    t.uploads.send({ text: "Read" });
    expect(t.sent).toEqual([]);
  });
});

it("counts the bytes of all files together", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source: { ...source, size: 30 } });
  t.uploads.add({ id: ID_2, source: { ...source, size: 10 } });
  await flush();
  expect(totalPercent(t.uploads.getItems())).toBeUndefined();
  t.requests[1]!.resolve();
  await flush();
  expect(totalPercent(t.uploads.getItems())).toBe(25);
  t.requests[0]!.options.onProgress!(20, 40);
  expect(totalPercent(t.uploads.getItems())).toBe(62);
});

const OTHER = "00000000-0000-4000-8000-000000000002";
const NAME = `[[file:${ID}:a]]`;

it("gives a removed file back one time, at its place, and deletes it only after that", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  t.uploads.add({ id: OTHER, source });
  await flush();
  t.requests[0]!.resolve();
  await flush();
  t.uploads.removeForNow(ID);
  expect(t.uploads.getItems().map((i) => i.id)).toEqual([OTHER]);
  expect(t.removeChatFile).not.toHaveBeenCalled();
  t.uploads.restore(ID);
  t.uploads.restore(ID);
  expect(t.uploads.getItems().map((i) => [i.id, i.status])).toEqual([
    [ID, "ready"],
    [OTHER, "uploading"],
  ]);
  t.uploads.removeForNow(ID);
  t.uploads.forgetRemoved(ID);
  expect(t.removeChatFile).toHaveBeenCalledExactlyOnceWith("bot", ID);
  expect(t.uploads.canRestore(ID)).toBe(false);
});

it("puts two removed files back at their places, for each order of Undo", () => {
  const ids = [1, 2, 3].map((n) => ID.replace(/1$/, String(n)));
  const t = setup();
  for (const id of ids) t.uploads.add({ id, source });
  for (const id of ids.slice(0, 2)) t.uploads.removeForNow(id);
  for (const id of ids.slice(0, 2)) t.uploads.restore(id);
  expect(t.uploads.getItems().map((i) => i.id)).toEqual(ids);
  t.uploads.close();
});

it("goes on with the upload of a removed file, also after a lost connection", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.uploads.removeForNow(ID);
  t.uploads.setConnected(false);
  t.uploads.setConnected(true);
  await flush();
  expect(t.uploadChatFile).toHaveBeenCalledTimes(2);
  t.requests[1]!.resolve();
  await flush();
  t.uploads.restore(ID);
  expect(t.status()).toBe("ready");
});

it("a waiting message whose only word is the name of a removed file does not go out", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.uploads.send({ text: NAME, kept: true });
  t.uploads.removeForNow(ID);
  expect(t.uploads.isHeld()).toBe(false);
  expect(t.sent).toEqual([]);
  expect(t.uploads.canRestore(ID)).toBe(true);
});

it("a removed file cannot return after the message went out, or when four files are there", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  t.requests[0]!.resolve();
  await flush();
  t.uploads.removeForNow(ID);
  t.uploads.send({ text: "Hi" });
  expect(t.sent).toEqual(["Hi"]);
  expect(t.uploads.canRestore(ID)).toBe(false);
  expect(t.removeChatFile).toHaveBeenCalledOnce();

  t.uploads.add({ id: ID, source });
  t.uploads.removeForNow(ID);
  for (const n of [3, 4, 5, 6]) t.uploads.add({ id: ID.replace(/1$/, String(n)), source });
  expect(t.uploads.canRestore(ID)).toBe(false);
  t.uploads.close();
});
