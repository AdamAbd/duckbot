import { deleteRecordings, readRecording, writeRecording } from "./recordings";

/** Small synchronous key-value store that each app supplies (`FeaturesConfig.storage`). */
export interface UiStorage {
  recordings?: {
    readRecording: typeof readRecording;
    writeRecording: typeof writeRecording;
    deleteRecordings: typeof deleteRecordings;
  };
  get(key: string): string | null;
  /** An empty value deletes the key. */
  set(key: string, value: string): void;
  /** All `duckbot.draft.*` keys, and possibly other keys. Sign-out finds the text of the User here. */
  keys(): string[];
  /** Web and Desktop: another tab changed the storage. */
  onChange?(listener: () => void): () => void;
}

const PREFIX = "duckbot.draft.";
/** Keys from before the key had the User in it. */
const OLD_KEY = /^duckbot\.draft\.(bot|group|channel|thread)\./;
const textPrefix = (userId: string) => `${PREFIX}user.${userId}.`;
const signOutKey = (userId: string) => `${PREFIX}sign-out.${userId}`;

/**
 * The text that one User wrote and did not send: Composer drafts and unsent messages. Sign-out
 * closes it, also in the other tabs. A closed `UserText` reads nothing and writes nothing, so a
 * late timer or a late answer cannot put the text back.
 */
export class UserText {
  private readonly markAtStart: string | null;
  /** Closes this tab also when the browser has no storage for the mark. */
  private closed = false;
  private readonly closeListeners = new Set<() => void>();

  constructor(
    private readonly storage: UiStorage,
    private readonly userId: string,
  ) {
    this.markAtStart = storage.get(signOutKey(userId));
  }

  /** Reads the sign-out mark each time: the event from another tab can come late. */
  get isOpen(): boolean {
    return !this.closed && this.storage.get(signOutKey(this.userId)) === this.markAtStart;
  }

  get(name: string): string | null {
    return this.isOpen ? this.storage.get(textPrefix(this.userId) + name) : null;
  }

  set(name: string, value: string): void {
    if (this.isOpen) this.storage.set(textPrefix(this.userId) + name, value);
  }

  /** The recording of a conversation that did not become text yet (speak to type). */
  async recording(name: string): Promise<Blob | null> {
    const audio = this.isOpen
      ? await (this.storage.recordings?.readRecording ?? readRecording)(this.userId, name)
      : null;
    return this.isOpen ? audio : null;
  }

  /** `null` deletes the recording. */
  async setRecording(name: string, audio: Blob | null): Promise<void> {
    if (!audio) await (this.storage.recordings?.deleteRecordings ?? deleteRecordings)(this.userId, name);
    else if (this.isOpen)
      await (this.storage.recordings?.writeRecording ?? writeRecording)(this.userId, name, audio, () => this.isOpen);
  }

  /** Delete the text of one conversation: its draft and each key below it, for example `bot.code-bot.outbox`. */
  forget(name: string): void {
    void this.setRecording(name, null);
    const prefix = textPrefix(this.userId);
    for (const key of this.storage.keys()) {
      if (key === prefix + name || key.startsWith(`${prefix}${name}.`)) this.set(key.slice(prefix.length), "");
    }
  }

  onClose(listener: () => void): () => void {
    this.closeListeners.add(listener);
    return () => void this.closeListeners.delete(listener);
  }

  close(): void {
    this.closed = true;
    for (const listener of this.closeListeners) listener();
    this.closeListeners.clear();
  }
}

/** For a page without a User: it keeps nothing. */
export const NO_USER_TEXT = new UserText({ get: () => null, set: () => {}, keys: () => [] }, "");
NO_USER_TEXT.close();

const texts = new WeakMap<UiStorage, Map<string, UserText>>();

export function userTextFor(storage: UiStorage, userId: string): UserText {
  let byUser = texts.get(storage);
  if (!byUser) texts.set(storage, (byUser = new Map()));
  let text = byUser.get(userId);
  if (!text) byUser.set(userId, (text = new UserText(storage, userId)));
  return text;
}

/** Forget the copies in memory. The next sign-in of this User starts with a new `UserText`. */
export function closeUserText(storage: UiStorage, userId: string): void {
  const byUser = texts.get(storage);
  byUser?.get(userId)?.close();
  byUser?.delete(userId);
}

/** Another User has the session now. The text of the Users before stays in the storage only. */
export function closeOtherUserTexts(storage: UiStorage, userId: string): void {
  for (const other of texts.get(storage)?.keys() ?? []) if (other !== userId) closeUserText(storage, other);
}

/** Sign-out: delete all text of this User from the storage and from memory. */
export function deleteUserText(storage: UiStorage, userId: string): void {
  // The mark goes first: from here on, no tab writes the text back.
  storage.set(signOutKey(userId), `${Date.now()}.${Math.random()}`);
  closeUserText(storage, userId);
  void (storage.recordings?.deleteRecordings ?? deleteRecordings)(userId);
  for (const key of storage.keys()) if (key.startsWith(textPrefix(userId))) storage.set(key, "");
}

/** Old keys do not tell which User wrote the text. Delete them and never show them. */
export function deleteOldText(storage: UiStorage): void {
  for (const key of storage.keys()) if (OLD_KEY.test(key)) storage.set(key, "");
}
