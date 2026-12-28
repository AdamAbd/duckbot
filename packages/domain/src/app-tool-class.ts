import type { ActionClass } from "./policy";

// Only type imports: the script `apps/web/scripts/update-app-tools.ts` runs this file with Node.

const READ_VERB = /(^|_)(GET|LIST|FETCH|SEARCH|FIND|READ|QUERY|DESCRIBE|LOOKUP|CHECK)(_|$)/;

/**
 * Names of a part of an App that some vendors put before the verb: `GITHUB_ACTIONS_GET_ARTIFACT`.
 * Add only nouns. A word that can also change something (`PIN`, `MAP`, `CREDIT`) must not be here,
 * because after these words the read verb decides.
 */
const AREAS = new RegExp(
  `^((${[
    "ACCOUNTS|ACL|ACTIONS|ACTIVITY|ADMIN|ADVISORIES|AGENT|AGENTS|ALPHA|AMAZON|API|ASSISTANT|ASYNC|AUTOMATIONS|BAIDU|BATCH",
    "BETA|BILLING|BING|CALENDAR|CAMPAIGNS|CHATS|CODE|COLORS|COMPANIES|COMPANY|COMPUTE|CONFIG|CONVERSATIONS|COPILOT",
    "DATASETS|DEPENDABOT|DYNAMICSCRM|EBAY|EMPLOYEE|EVENT|EVENTS|FILES|FOLDERS|FREE_BUSY|GOOGLE|GROUPS|HISTORY|HOSTED",
    "HOTEL|INSIGHTS|INTERACTIONS|ISSUES|JOBS|MAPS|MEETINGS|MESSAGES|MESSAGING|META|MIGRATIONS|NAVER|NEARBY|NEWS|OIDC",
    "ONEDRIVE|ORGANIZATION|ORGANIZATIONS|ORGS|PAGES|PEOPLE|PRESENTATIONS|PRIVATE|PROJECTS|PULLS|QUALITY|RCW|REG",
    "REGISTRIES|REPOS|RINGCX|RINGEX|ROOMS|SCANNING|SCHOLAR|SCIM|SECRET|SECURITY|SESSIONS|SETTINGS|SHOPPING|SPACES",
    "SPREADSHEETS|TASKS|TEAMS|TRENDS|USAGE|USER|USERS|VALUES|WALMART|WEB|WEBHOOKS|YAHOO|YANDEX",
  ].join("|")})(_+|$))*$`,
);

/** The name says that these tools read, but the vendor says that they change data. */
const NOT_READ: ReadonlySet<string> = new Set([
  "ASHBY_GET_REFERRAL_FORM", // makes the form when it is absent
  "CANVAS_GET_UPLOADED_MEDIA_FOLDER_FOR_USER", // makes the folder when it is absent
  "CLICKSEND_GET_LISTS_IMPORT", // imports contacts
  "EXA_BATCH_SEARCH_MONITORS", // pauses or deletes monitors
  "FLY_CHECK_JOBS", // runs any GraphQL
  "MEMOCORE_MCP_READ_INBOX", // marks messages as read
  "SHORT_IO_GET_LINK_TWEETBOT", // makes a link
]);

/**
 * True only when the name says that the tool reads and does nothing else. It needs the App, because
 * the name of an App can have a read verb too: `HLR_LOOKUP_PAUSE_BATCH` is `Pause batch` of `hlr_lookup`.
 */
function namesRead(slug: string, toolkit: string | undefined): boolean {
  const prefix = `${toolkit?.toUpperCase()}_`;
  if (!toolkit || !slug.startsWith(prefix) || NOT_READ.has(slug)) return false;
  const action = slug.slice(prefix.length);
  const at = action.search(READ_VERB);
  if (at < 0 || !AREAS.test(action.slice(0, at))) return false;
  const [verb, next, second] = action.slice(at).split("_").filter(Boolean);
  // To check in a guest or to check out a file changes data.
  if (verb === "CHECK" && (next === "IN" || next === "OUT")) return false;
  // `GOOGLEBIGQUERY_QUERY` can do anything that the query says.
  if (verb === "QUERY" && ((at === 0 && !next) || /(^|_)(SQL|GRAPHQL|CYPHER)(_|$)/.test(action))) return false;
  // `Search AI` is a product: `KORE_AI_SEARCH_AI_INITIATE_TRAINING`.
  if (verb === "SEARCH" && next === "AI") return false;
  // `CALENDAR_LIST_WATCH` makes a notification channel, and `GET_MUTATION_COMPLEXITY` runs the mutation.
  if (/_(INITIATE|SUBMIT|MUTATION)(_|$)|_(WATCH|APPROVE|REJECT)$/.test(action)) return false;
  // `LIST_AND_MANAGE_FLAGS`: the second verb must also read.
  if (next === "AND" || next === "OR" || next === "THEN") return second !== undefined && READ_VERB.test(second);
  return true;
}

/** The App of a slug: the longest of these names that the slug starts with. */
export function toolkitOfSlug(slug: string, toolkits: ReadonlyArray<string>): string | undefined {
  return toolkits
    .filter((t) => t !== "" && slug.toUpperCase().startsWith(`${t.toUpperCase()}_`))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Action Class for an App (Composio) tool from its tags and slug. Tags are hints from the
 * vendor; the slug verb decides when tags are missing. Anything unknown is `destructive`,
 * so it always asks and can never become permanent Allow.
 *
 * A write verb at any position wins over a read verb and over a read-only tag: `TRELLO_CREATE_LIST`
 * changes data although `LIST` is also a read verb. `SET`, `DRAFT`, and `LABEL` can be nouns
 * (`GET_LABEL`), so for these the first verb of the slug decides.
 *
 * `read` needs more, because Policy can permit it without a question. The read verb must be the first
 * word after the App, or come after known areas of the App. `APPROVE_QUERY_TEMPLATE` starts with an
 * unknown verb, so it is not a read. If you make a rule stricter, also remove the less strict rows of
 * `app_tool_classes` with a `BotAgent` migration: each Bot keeps the classes that it found there.
 */
export function classifyAppTool(slug: string, tags: ReadonlyArray<string> = [], toolkit?: string): ActionClass {
  return knownAppToolClass(slug, tags, toolkit) ?? "destructive";
}

/** The same rules, but `null` when nothing says what the tool does. */
export function knownAppToolClass(
  slug: string,
  tags: ReadonlyArray<string> = [],
  toolkit?: string,
): ActionClass | null {
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if (t.has("destructivehint") || t.has("destructive")) return "destructive";
  const s = slug.toUpperCase();
  // Stripe cancels with `DELETEV1_SUBSCRIPTIONS_LIST_SUBSCRIPTIONS`.
  if (/(^|_)(DELETE|REMOVE|TRASH|DESTROY|PURGE|CANCEL|REVOKE|ARCHIVE)(V\d+)?(_|$)/.test(s)) return "destructive";
  if (/(^|_)(PAY|PURCHASE|CHARGE|BUY|SUBSCRIBE|REFUND|TRANSFER)(_|$)/.test(s)) return "spend";
  if (/(^|_)(SEND|REPLY|FORWARD|POST|PUBLISH|SHARE|INVITE|NOTIFY)(_|$)/.test(s)) return "send";
  if (/(^|_)(CREATE|UPDATE|ADD|EDIT|PATCH|MOVE|INSERT|UPLOAD|MODIFY|RENAME|MARK|REPLACE)(_|$)/.test(s)) return "write";
  const read = s.search(READ_VERB);
  const write = s.search(/(^|_)(SET|DRAFT|LABEL)(_|$)/);
  if (write >= 0 && (read < 0 || write < read)) return "write";
  if (t.has("readonlyhint") || t.has("read_only")) return "read";
  return namesRead(s, toolkit) ? "read" : null;
}
