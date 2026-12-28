import type { ActionClass } from "./policy";

// Only type imports: the script `apps/web/scripts/update-app-tools.ts` runs this file with Node.

/**
 * Action Class for an App (Composio) tool from its tags and slug. Tags are hints from the
 * vendor; the slug verb decides when tags are missing. Anything unknown is `destructive`,
 * so it always asks and can never become permanent Allow.
 *
 * A write verb wins over a read verb and over a read-only tag: `TRELLO_CREATE_LIST` changes data
 * although `LIST` is also a read verb. `SET`, `DRAFT`, and `LABEL` can be nouns (`GET_LABEL`), so
 * for these the first verb of the slug decides. `EXECUTE_SQL_QUERY` can do anything that the query says,
 * so its name says nothing.
 */
export function classifyAppTool(slug: string, tags: ReadonlyArray<string> = []): ActionClass {
  return knownAppToolClass(slug, tags) ?? "destructive";
}

/** The same rules, but `null` when nothing says what the tool does. */
export function knownAppToolClass(slug: string, tags: ReadonlyArray<string> = []): ActionClass | null {
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if (t.has("destructivehint") || t.has("destructive")) return "destructive";
  const s = slug.toUpperCase();
  if (/(^|_)(DELETE|REMOVE|TRASH|DESTROY|PURGE|CANCEL|REVOKE|ARCHIVE)(_|$)/.test(s)) return "destructive";
  if (/(^|_)(PAY|PURCHASE|CHARGE|BUY|SUBSCRIBE|REFUND|TRANSFER)(_|$)/.test(s)) return "spend";
  if (/(^|_)(SEND|REPLY|FORWARD|POST|PUBLISH|SHARE|INVITE|NOTIFY)(_|$)/.test(s)) return "send";
  if (/(^|_)(CREATE|UPDATE|ADD|EDIT|PATCH|MOVE|INSERT|UPLOAD|MODIFY|RENAME|MARK|REPLACE)(_|$)/.test(s)) return "write";
  const read = s.search(/(^|_)(GET|LIST|FETCH|SEARCH|FIND|READ|QUERY|DESCRIBE|LOOKUP|CHECK)(_|$)/);
  const write = s.search(/(^|_)(SET|DRAFT|LABEL)(_|$)/);
  if (write >= 0 && (read < 0 || write < read)) return "write";
  if (t.has("readonlyhint") || t.has("read_only")) return "read";
  const run = s.search(/(^|_)(EXECUTE|RUN)(_|$)/);
  if (read >= 0 && (run < 0 || read < run)) return "read";
  return null;
}
