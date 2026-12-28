import { describe, expect, it } from "vite-plus/test";
import { ChatMessage } from "./chat";
import { MAX_QUOTE_CHARS, Quote, quoteOf } from "./quote";

const from = (text: string, files?: { name: string }[]) => ({
  messageId: "m1",
  author: "bot" as const,
  text,
  ...(files ? { files } : {}),
});

describe("quoteOf", () => {
  it("has the first line of a message, without its Markdown", () => {
    expect(quoteOf(from("\n## Sam is **free**\n\nThursday"))).toEqual({
      messageId: "m1",
      author: "bot",
      kind: "message",
      text: "Sam is free",
    });
    expect(quoteOf(from("- [Plan](https://a.co)\n- Two"))?.text).toBe("Plan");
    expect(quoteOf(from("```ts\nlet a = 1;\nlet b;\n```"))?.text).toBe("let a = 1;");
    expect(quoteOf(from("Run `rm *.log` *now*"))?.text).toBe("Run rm *.log now");
    expect(quoteOf(from("`a` - 2 * 3 * 4 in *.ts and *.js?"))?.text).toBe("a - 2 * 3 * 4 in *.ts and *.js?");
    expect(quoteOf(from("***"))?.text).toBe("***");
  });

  it("has only the selected words, or the file names of a message without text", () => {
    expect(quoteOf(from("Sam is free"), " free\n")).toMatchObject({ kind: "words", text: "free" });
    expect(quoteOf(from("", [{ name: "a.pdf" }, { name: "b.pdf" }]))).toMatchObject({
      kind: "file",
      text: "a.pdf, b.pdf",
    });
    expect(quoteOf(from("See this", [{ name: "a.pdf" }]))).toMatchObject({ kind: "message", text: "See this" });
    expect(quoteOf(from(""))).toBeNull();
  });

  it("cuts a long text, and never in the middle of an emoji", () => {
    const quote = quoteOf(from("x"), `${"x".repeat(MAX_QUOTE_CHARS - 2)}🦆🦆`)!;
    expect(quote.text).toBe(`${"x".repeat(MAX_QUOTE_CHARS - 2)}…`);
    expect(Quote.parse(quote)).toEqual(quote);
  });
});

it("a Quote from another version does not break the message", () => {
  const message = (quote: unknown) =>
    ChatMessage.parse({
      id: "m2",
      threadId: "main",
      role: "user",
      parts: [{ type: "text", content: "Hi", quote }],
      createdAt: new Date(0).toISOString(),
    });
  const quote = quoteOf(from("Hello"));
  expect(message(quote).parts).toEqual([{ type: "text", content: "Hi", quote }]);
  expect(message({ kind: "poll" }).parts).toMatchObject([{ type: "text", content: "Hi" }]);
});
