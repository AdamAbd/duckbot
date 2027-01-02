import {
  cacheDirectory,
  deleteAsync,
  getInfoAsync,
  makeDirectoryAsync,
  moveAsync,
  writeAsStringAsync,
} from "expo-file-system/legacy";
import { toBase64 } from "./save-file";

/** Serialize writes with sign-out. Only the app can read its cache. Android can clear it under storage pressure. */
let pending = Promise.resolve();
function next<T>(work: () => Promise<T>) {
  const result = pending.then(work);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}
function location(scope: string, user: string, name?: string) {
  if (!cacheDirectory) throw new Error("No app cache");
  const folder = cacheDirectory + scope + "voice-" + encodeURIComponent(user) + "/";
  return name === undefined ? folder : folder + "draft-" + encodeURIComponent(name) + ".m4a";
}
// The upload uses a native Blob. Keep its source only while the recorder owns the file.
const sources = new WeakMap<Blob, string>();
export async function saveRecordedFile(audio: Blob, uri: string, save: (audio: Blob) => Promise<void>) {
  sources.set(audio, uri);
  try {
    await save(audio);
  } finally {
    sources.delete(audio);
  }
}

export function createVoiceDrafts(scope: string) {
  return {
    readRecording: (user: string, name: string) =>
      next(async () => {
        const path = location(scope, user, name);
        if (!(await getInfoAsync(path)).exists) return null;
        const file = await (await fetch(path)).blob();
        return file.slice(0, file.size, "audio/mp4");
      }).catch(() => null),
    writeRecording: (user: string, name: string, audio: Blob, permitted: () => boolean) =>
      next(async () => {
        if (!permitted()) return;
        await makeDirectoryAsync(location(scope, user), { intermediates: true });
        const from = sources.get(audio);
        const to = location(scope, user, name);
        if (!permitted()) return;
        if (from) {
          try {
            await moveAsync({ from, to });
            return;
          } catch {
            // Keep the upload available for Retry when the recorder file has gone away.
          }
        }
        const bytes = await toBase64(audio);
        if (permitted()) await writeAsStringAsync(to, bytes, { encoding: "base64" });
      }),
    deleteRecordings: (user: string, name?: string) =>
      next(() => deleteAsync(location(scope, user, name), { idempotent: true })).catch(() => {}),
  };
}
export const voiceDrafts = createVoiceDrafts("");
