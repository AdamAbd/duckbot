/**
 * The Composer serializes to Markdown, which escapes plain characters (`E2E\_TOKEN`), emits
 * backslash hard breaks (`\\\n`), and turns pasted emails and URLs into links
 * (`[a@b.co](mailto:a@b.co)`). Undo those artifacts while keeping valid Markdown syntax intact
 * (user messages render as Markdown and `/` probes reach the Bot as typed).
 */
export function composerText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]+)\]\((?:mailto:)?([^)\s]+)\)/g, (all, label: string, href: string) =>
      label === href || `mailto:${label}` === href || label.replace(/\\(.)/g, "$1") === href ? label : all,
    )
    .replace(/\\\r?\n/g, "\n")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|<])/g, "$1")
    .trim();
}
