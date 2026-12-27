/**
 * A File Name in the Markdown of the Composer: `[[file:<id>:<name>]]`. Only letters, digits and `%` are in the
 * name, so no file name can become Markdown. The app changes it into the plain name before it saves a message.
 * The id is a UUID, so text such as `[[file:a:b]]` that the User writes stays text.
 */
const TOKEN = String.raw`\[\[file:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):((?:[A-Za-z0-9]|%[0-9A-F]{2})+)\]\]`;

export interface FileNameRef {
  id: string;
  name: string;
}

export function fileNameToken({ id, name }: FileNameRef): string {
  const safe = encodeURIComponent(name.replace(/\p{Surrogate}/gu, "\uFFFD")).replace(
    /[^A-Za-z0-9%]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `[[file:${id}:${safe}]]`;
}

function decode(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The first File Name, only when the text starts with it. */
export function leadingFileName(markdown: string): (FileNameRef & { raw: string }) | null {
  const match = new RegExp(`^${TOKEN}`).exec(markdown);
  return match && { raw: match[0], id: match[1]!, name: decode(match[2]!) };
}

/** The Markdown of the Composer in parts: each File Name is its file. */
export function splitFileNames(markdown: string): (string | FileNameRef)[] {
  const parts: (string | FileNameRef)[] = [];
  let end = 0;
  for (const match of markdown.matchAll(new RegExp(TOKEN, "g"))) {
    if (match.index > end) parts.push(markdown.slice(end, match.index));
    parts.push({ id: match[1]!, name: decode(match[2]!) });
    end = match.index + match[0].length;
  }
  if (end < markdown.length) parts.push(markdown.slice(end));
  return parts;
}

/** Each character that Markdown can read gets a backslash. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[!-/:-@[-`{-~]/g, "\\$&");
}

/** A file that is not in the message has no File Name: its name is plain text. */
export function keepKnownFileNames(markdown: string, known: ReadonlySet<string>): string {
  return splitFileNames(markdown)
    .map((part) =>
      typeof part === "string" ? part : known.has(part.id) ? fileNameToken(part) : escapeMarkdown(part.name),
    )
    .join("");
}
