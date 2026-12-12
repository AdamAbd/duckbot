import { describe, expect, it } from "vite-plus/test";
import { splitLabels } from "./labels";

describe("splitLabels", () => {
  it("takes leading key=value tokens as Thread labels", () => {
    expect(splitLabels("status=open owner=research-bot Check the price")).toEqual({
      labels: { status: "open", owner: "research-bot" },
      markdown: "Check the price",
    });
  });

  it("keeps plain text and later lines unchanged", () => {
    expect(splitLabels("Check a=b later")).toEqual({ labels: {}, markdown: "Check a=b later" });
    expect(splitLabels("status=open\nLine two")).toEqual({ labels: { status: "open" }, markdown: "Line two" });
  });

  it("returns empty text when the message holds labels only", () => {
    expect(splitLabels("status=done").markdown).toBe("");
  });
});
