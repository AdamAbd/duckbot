import { ApiError, type UploadOptions } from "@duckbot/data";
import type { ChatFile } from "@duckbot/domain";
import { expect, it, vi } from "vite-plus/test";
import { ChatUploads, uploadPercent } from "./chat-uploads";

const ID = "00000000-0000-4000-8000-000000000001";
const FILE: ChatFile = { id: ID, name: "a.txt", mime: "text/plain", size: 2 };
const source = { name: "a.txt", size: 2, type: "text/plain", readBase64: async () => "b2s=" };
const flush = () => new Promise((resolve) => setTimeout(resolve));

function setup() {
  const requests: Array<{ options: UploadOptions; resolve: () => void; reject: (error: Error) => void }> = [];
  const uploadChatFile = vi.fn(
    (_bot: string, _body: { id?: string }, options: UploadOptions = {}) =>
      new Promise<ChatFile>((resolve, reject) => {
        requests.push({ options, resolve: () => resolve(FILE), reject });
      }),
  );
  const removeChatFile = vi.fn(async () => ({ ok: true as const }));
  const uploads = new ChatUploads({ uploadChatFile, removeChatFile } as never, "bot");
  return { uploads, uploadChatFile, removeChatFile, requests, status: () => uploads.getItems()[0]?.status };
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

it("gives the files only when all are ready, and deletes a file that the User removes", async () => {
  const t = setup();
  t.uploads.add({ id: ID, source });
  await flush();
  expect(t.uploads.take()).toBeNull();
  t.uploads.remove(ID);
  expect(t.removeChatFile).not.toHaveBeenCalled();
  t.requests[0]!.resolve();
  await flush();
  expect(t.removeChatFile).toHaveBeenCalledExactlyOnceWith("bot", ID);

  t.uploads.add({ id: ID, source });
  await flush();
  t.requests[1]!.resolve();
  await flush();
  expect(t.uploads.take()).toEqual([FILE]);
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
