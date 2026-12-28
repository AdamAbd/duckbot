/**
 * Recordings that did not become text yet, on this device only: one for each conversation of a User. IndexedDB
 * keeps them over a reload. Use them through `UserText`, which closes at sign-out.
 */
const STORE = "recordings";

interface Saved {
  audio: ArrayBuffer;
  type: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("duckbot-recordings", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** One after the other: a delete that comes after a save also runs after it. */
let queue: Promise<unknown> = Promise.resolve();
function next<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

/** Runs one step. Without IndexedDB (mobile, or a private window that blocks it) it does nothing. */
async function run<T>(
  mode: IDBTransactionMode,
  step: (store: IDBObjectStore) => IDBRequest<T> | null,
): Promise<T | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  try {
    const db = await open();
    try {
      return await new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = step(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // The recording stays in memory until the User leaves the conversation.
    return undefined;
  }
}

export async function readRecording(userId: string, name: string): Promise<Blob | null> {
  const saved = await next(() => run<Saved | undefined>("readonly", (store) => store.get([userId, name])));
  return saved ? new Blob([saved.audio], { type: saved.type }) : null;
}

/** `permitted` runs last, so a sign-out during the write saves nothing. */
export async function writeRecording(
  userId: string,
  name: string,
  audio: Blob,
  permitted: () => boolean,
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await next(async () => {
    const saved: Saved = { audio: await audio.arrayBuffer(), type: audio.type };
    await run("readwrite", (store) => (permitted() ? store.put(saved, [userId, name]) : null));
  });
}

/** The recording of one conversation, or all recordings of this User. */
export async function deleteRecordings(userId: string, name?: string): Promise<void> {
  // An array sorts after each string, so this range has each name of the User.
  const keys = name === undefined ? () => IDBKeyRange.bound([userId], [userId, []]) : () => [userId, name];
  await next(() => run("readwrite", (store) => store.delete(keys())));
}
