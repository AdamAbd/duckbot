import {
  cacheDirectory,
  deleteAsync,
  getInfoAsync,
  makeDirectoryAsync,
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
function location(user: string, name?: string) {
  if (!cacheDirectory) throw new Error("No app cache");
  const folder = cacheDirectory + "voice-" + encodeURIComponent(user) + "/";
  return name === undefined ? folder : folder + "draft-" + encodeURIComponent(name) + ".m4a";
}
export const voiceDrafts = {
  readRecording: (user: string, name: string) =>
    next(async () => {
      const path = location(user, name);
      if (!(await getInfoAsync(path)).exists) return null;
      const file = await (await fetch(path)).blob();
      return file.slice(0, file.size, "audio/mp4");
    }).catch(() => null),
  writeRecording: (user: string, name: string, audio: Blob, permitted: () => boolean) =>
    next(async () => {
      const bytes = await toBase64(audio);
      if (!permitted()) return;
      await makeDirectoryAsync(location(user), { intermediates: true });
      if (permitted()) await writeAsStringAsync(location(user, name), bytes, { encoding: "base64" });
    }),
  deleteRecordings: (user: string, name?: string) =>
    next(() => deleteAsync(location(user, name), { idempotent: true })).catch(() => {}),
};
