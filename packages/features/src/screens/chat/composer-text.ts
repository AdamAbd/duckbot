/**
 * The Composer serializes to Markdown, which escapes plain characters (`E2E\_TOKEN`) and turns
 * pasted emails and URLs into links (`[a@b.co](mailto:a@b.co)`). User messages are plain text
 * in the thread (and `/` probes must reach the Bot as typed), so undo those two things only.
 */
export function composerText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]+)\]\((?:mailto:)?([^)\s]+)\)/g, (all, label: string, href: string) =>
      label === href || `mailto:${label}` === href || label.replace(/\\(.)/g, "$1") === href ? label : all,
    )
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|<])/g, "$1")
    .trim();
}
