import { describe, expect, it } from "vite-plus/test";
import { ChatFile, fileNameParts, splitChatFiles, withChatFiles, withFileNames } from "./chat-files";
import { PostGroupMessageInput, PostReplyInput, PostThreadInput } from "./collaboration";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const file = (n: number, name: string): ChatFile => ({ id: id(n), name, mime: "application/pdf", size: n });
const idsOf = (message: string) => {
  const { text, files } = splitChatFiles(message);
  return fileNameParts(text, files).map((p) => (typeof p === "string" ? p : p.id));
};

describe("File Names in the text", () => {
  it("keeps the name in the text and the file at its position", () => {
    const message = withFileNames(["Does ", { id: id(1) }, " match?"], [file(1, "plan.pdf")]);
    expect(splitChatFiles(message).text).toBe("Does plan.pdf match?");
    expect(idsOf(message)).toEqual(["Does ", id(1), " match?"]);
  });

  it("points to the correct one of two files with the same name, and names a file two times", () => {
    const files = [file(1, "plan.pdf"), file(2, "plan.pdf")];
    const message = withFileNames([{ id: id(2) }, " or ", { id: id(1) }, " or ", { id: id(2) }], files);
    expect(idsOf(message)).toEqual([id(2), " or ", id(1), " or ", id(2)]);
  });

  it("does not take a typed name for a File Name", () => {
    expect(idsOf(withFileNames(["Read plan.pdf"], [file(1, "plan.pdf")]))).toEqual(["Read plan.pdf"]);
  });

  it("keeps unusual names", () => {
    const name = 'a [x](y) "q" <b> *🦆*.pdf';
    const message = withFileNames(["🦆 ", { id: id(1) }, "!"], [file(1, name)]);
    expect(splitChatFiles(message).text).toBe(`🦆 ${name}!`);
    expect(idsOf(message)).toEqual(["🦆 ", id(1), "!"]);
  });

  it("removes the name of a file that is gone, with one space", () => {
    const parts = ["Does ", { id: id(1) }, " match?"];
    expect(withFileNames(parts, [])).toBe("Does match?");
    expect(withFileNames([{ id: id(1) }, " Read ", { id: id(2) }], [file(2, "b.pdf")])).toContain("Read b.pdf");
    expect(idsOf(withFileNames([{ id: id(1) }, " Read ", { id: id(2) }], [file(2, "b.pdf")]))).toEqual([
      "Read ",
      id(2),
    ]);
    expect(withFileNames([{ id: id(1) }], [])).toBe("");
  });

  it("reads old messages, and an app that does not know positions reads new ones", () => {
    expect(idsOf(withChatFiles("Read this", [file(1, "plan.pdf")]))).toEqual(["Read this"]);
    const stored = withFileNames([{ id: id(1) }], [file(1, "plan.pdf")]);
    const list = JSON.parse(stored.slice(stored.indexOf("[duckbot-files:v1]") + 18)) as unknown[];
    expect(ChatFile.parse(list[0])).toEqual(file(1, "plan.pdf"));
  });

  it("ignores wrong positions and keeps the file", () => {
    for (const at of [[99], [-1], "x", [1]]) {
      const message = withChatFiles("plan.pdf", [{ ...file(1, "plan.pdf"), at: at as number[] }]);
      expect(splitChatFiles(message)).toEqual({ text: "plan.pdf", files: [file(1, "plan.pdf")] });
    }
  });
});

describe("files of a Group, a Channel, and a Thread (#51)", () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => file(i + 1, `${i}.pdf`));
  it.each([
    ["Group", (text: string, attachments?: ChatFile[]) => PostGroupMessageInput.safeParse({ text, attachments })],
    ["Channel", (markdown: string, attachments?: ChatFile[]) => PostThreadInput.safeParse({ markdown, attachments })],
    ["Thread", (markdown: string, attachments?: ChatFile[]) => PostReplyInput.safeParse({ markdown, attachments })],
  ])("a message in a %s has text or files, four files at most, and no hidden file list", (_name, parse) => {
    expect(parse("Hi").success).toBe(true);
    expect(parse("", files(4)).success).toBe(true);
    expect(parse("  ").success).toBe(false);
    expect(parse("Hi", files(5)).success).toBe(false);
    expect(parse("Hi", [{ ...file(1, "a.pdf"), size: 5 * 1024 * 1024 + 1 }]).success).toBe(false);
    expect(parse(withChatFiles("Hi", files(1))).success).toBe(false);
  });
});
