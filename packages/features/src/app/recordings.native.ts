/** Keep a failed take in this app session. Sign-out clears the User's recordings. */
const recordings = new Map<string, Map<string, Blob>>();
export async function readRecording(userId: string, name: string) {
  return recordings.get(userId)?.get(name) ?? null;
}
export async function writeRecording(userId: string, name: string, audio: Blob, permitted: () => boolean) {
  if (!permitted()) return;
  const saved = recordings.get(userId) ?? new Map<string, Blob>();
  saved.set(name, audio);
  recordings.set(userId, saved);
}
export async function deleteRecordings(userId: string, name?: string) {
  if (name === undefined) recordings.delete(userId);
  else recordings.get(userId)?.delete(name);
}
