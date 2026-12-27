import { expect, it } from "vite-plus/test";
import { loadEmojis, pickerGroups } from "./emojis";

it("has the full list, and finds emojis by the start of a word", async () => {
  const groups = await loadEmojis();
  expect(groups.map((g) => g.label)).toEqual(
    "Smileys Hands People Nature Food Travel Activities Objects Symbols Flags".split(" "),
  );
  const find = (query: string) => pickerGroups(groups, query, []).flatMap((g) => g.emojis.map((e) => e.emoji));
  expect(find("thumbs up")).toEqual(["👍"]);
  expect(find("smile")).toContain("😊");
  expect(find("Indonesia")).toEqual(["🇮🇩"]);
  expect(find("🎉")).toEqual(["🎉"]);
  expect(find("nothing like this")).toEqual([]);
  const [recent, smileys] = pickerGroups(groups, " ", ["👍"]);
  expect(recent).toEqual({ label: "Recent", emojis: [{ emoji: "👍", name: "thumbs up" }] });
  expect(smileys!.label).toBe("Smileys");
});
