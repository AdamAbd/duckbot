import { describe, expect, it } from "vite-plus/test";
import { splitLabels } from "./labels";

describe("splitLabels", () => {
  it("takes leading key=value tokens as Thread labels", () => {
    expect(splitLabels("status=open owner=research-bot Check the price")).toEqual({
      labels: { status: "open", owner: "research-bot" },
      markdown: "Check the price",
      removed: 31,
    });
  });

  it("tells how far the text moved, and does not change its spaces", () => {
    const text = "  status=open   Read  a.txt\n\n  and b.txt ";
    const { markdown, removed } = splitLabels(text);
    expect(markdown).toBe("Read  a.txt\n\n  and b.txt");
    for (const name of ["a.txt", "b.txt"]) expect(markdown.indexOf(name)).toBe(text.indexOf(name) - removed);
  });

  it("keeps plain text and later lines unchanged", () => {
    expect(splitLabels("Check a=b later")).toEqual({ labels: {}, markdown: "Check a=b later", removed: 0 });
    expect(splitLabels("status=open\nLine two")).toEqual({
      labels: { status: "open" },
      markdown: "Line two",
      removed: 12,
    });
  });

  it("returns empty text when the message holds labels only", () => {
    expect(splitLabels("status=done").markdown).toBe("");
  });
});
