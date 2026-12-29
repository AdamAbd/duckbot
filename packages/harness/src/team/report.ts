/**
 * Static read-only reports (M6): a Bot publishes Markdown as one HTML page on R2 behind a
 * revocable link. The link token is random; D1 stores only its SHA-256. Revoking deletes the R2
 * object, so the link answers 404 from then on.
 */

export const REPORT_PATH = "/api/r/";

export function reportR2Key(userId: string, reportId: string): string {
  return `reports/${userId}/${reportId}.html`;
}

/** 32 random bytes, base64url. */
export function newReportToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashReportToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

/**
 * Small, safe Markdown subset: headings, lists, tables as preformatted text, paragraphs. All
 * text is escaped first; no links, images, scripts, or raw HTML ever reach the page.
 */
export function renderReportHtml(title: string, markdown: string): string {
  const out: string[] = [];
  let list: string[] = [];
  let pre: string[] = [];
  const flushList = () => {
    if (list.length > 0) out.push(`<ul>${list.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`);
    list = [];
  };
  const flushPre = () => {
    if (pre.length > 0) out.push(`<pre>${escapeHtml(pre.join("\n"))}</pre>`);
    pre = [];
  };
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (line.startsWith("|")) {
      flushList();
      pre.push(line);
      continue;
    }
    flushPre();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (heading) {
      flushList();
      const level = heading[1]!.length + 1;
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
    } else if (item) {
      list.push(item[1]!);
    } else if (line.trim() === "") {
      flushList();
    } else {
      flushList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  flushList();
  flushPre();
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">',
    `<title>${escapeHtml(title)}</title>`,
    "<style>body{font:14px/1.5 system-ui,sans-serif;color:#171717;max-width:640px;margin:48px auto;padding:0 16px}h1{font-size:24px}h2,h3,h4{font-size:14px}pre{overflow:auto;background:#f7f7f7;padding:8px}</style>",
    `</head><body><h1>${escapeHtml(title)}</h1>`,
    ...out,
    "</body></html>",
  ].join("\n");
}
