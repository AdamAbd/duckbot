import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { deleteRecordings, readRecording, writeRecording } from "./recordings";

/** Enough of IndexedDB for one store: each request is ready when its transaction completes. */
function fakeIndexedDb() {
  const rows = new Map<string, unknown>();
  const done = (result?: unknown) => ({ result });
  const store = {
    get: (key: unknown) => done(rows.get(JSON.stringify(key))),
    put: (value: unknown, key: unknown) => done(rows.set(JSON.stringify(key), value)),
    delete: (key: unknown) => done(rows.delete(JSON.stringify(key))),
  };
  const transaction = () => {
    const tx = { objectStore: () => store, oncomplete: () => {} };
    setTimeout(() => tx.oncomplete());
    return tx;
  };
  const open = () => {
    const request = { result: { transaction, close: () => {} }, onsuccess: () => {} };
    setTimeout(() => request.onsuccess());
    return request;
  };
  return { open };
}

beforeEach(() => void vi.stubGlobal("indexedDB", fakeIndexedDb()));
afterEach(() => void vi.unstubAllGlobals());

const audio = (text: string) => new Blob([text], { type: "audio/webm" });

it("reads the recording that it saved", async () => {
  void writeRecording("user", "bot.cos", audio("voice"), () => true);
  const kept = await readRecording("user", "bot.cos");
  expect(await kept?.text()).toBe("voice");
  expect(kept?.type).toBe("audio/webm");
});

it("does not bring back a recording that the User discarded during the save", async () => {
  const slow = audio("voice");
  slow.arrayBuffer = async () => {
    await new Promise((ready) => setTimeout(ready, 30));
    return new ArrayBuffer(5);
  };
  await Promise.all([writeRecording("user", "bot.cos", slow, () => true), deleteRecordings("user", "bot.cos")]);
  expect(await readRecording("user", "bot.cos")).toBeNull();
});

it("saves nothing after a sign-out", async () => {
  await writeRecording("user", "bot.cos", audio("voice"), () => false);
  expect(await readRecording("user", "bot.cos")).toBeNull();
});
