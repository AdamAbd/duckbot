import { expect, it, vi } from "vite-plus/test";
import { voiceDrafts } from "./voice-drafts";

const files = vi.hoisted(() => new Map<string, string>());
vi.mock("./save-file", () => ({ toBase64: async () => "YQ==" }));
vi.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: vi.fn(),
  writeAsStringAsync: async (path: string, data: string) => {
    files.set(path, data);
  },
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  deleteAsync: async (path: string) => {
    for (const key of files.keys())
      if (key === path || key.startsWith(path + "/") || (path.endsWith("/") && key.startsWith(path))) files.delete(key);
  },
}));

it("restores a recording after restart and clears only the signed-out User", async () => {
  vi.stubGlobal("fetch", async () => new Response("a"));
  try {
    const audio = new Blob(["a"]);
    await voiceDrafts.writeRecording("a", "chat/1", audio, () => true);
    expect(await voiceDrafts.readRecording("ab", "chat/1")).toBeNull();
    vi.resetModules();
    const { voiceDrafts: again } = await import("./voice-drafts");
    expect((await again.readRecording("a", "chat/1"))?.type).toBe("audio/mp4");
    await again.writeRecording("ab", "chat/1", audio, () => true);
    await Promise.all([again.writeRecording("a", "late", audio, () => true), again.deleteRecordings("a")]);
    await again.writeRecording("a", "stale", audio, () => false);
    expect([...files.keys()]).toEqual(["file:///cache/voice-ab/draft-chat%2F1.m4a"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("does not restore a recording for the same User ID on another server", async () => {
  const { createVoiceDrafts } = await import("./voice-drafts");
  await voiceDrafts.writeRecording("same", "chat", new Blob(["a"]), () => true);
  expect(await createVoiceDrafts("server.1.").readRecording("same", "chat")).toBeNull();
  await voiceDrafts.deleteRecordings("same");
});
