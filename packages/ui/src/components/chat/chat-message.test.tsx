// @vitest-environment jsdom
import { renderHtml } from "@tanstack/markdown/html";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { readPart } from "../../lib/message-parts";
import { escapeMarkdown } from "../composer/file-names";
import { ChatMessage } from "./chat-message.web";

afterEach(cleanup);

it("shows only the header when a Bot message has cards and no text", () => {
  const header = { name: "Research Bot", character: "research-bot" as const };
  const { container } = render(<ChatMessage sender="bot" text="" header={header} />);
  expect(screen.getByText("Research Bot")).toBeTruthy();
  expect(container.querySelector('[data-slot="bubble-content"]')).toBeNull();
});

it("tints the Bot bubble only with a Bot Tint, and never the User bubble", () => {
  const { container } = render(
    <>
      <ChatMessage sender="bot" text="Tinted" tint="blue" />
      <ChatMessage sender="bot" text="Grey" />
      <ChatMessage sender="user" text="Mine" tint="blue" />
    </>,
  );
  const [tinted, grey, mine] = [...container.querySelectorAll('[data-slot="bubble"]')].map((b) => b.className);
  expect(tinted).toContain("bg-tint-blue");
  expect(tinted).not.toContain("bubble-content]:bg-secondary");
  expect(grey).toContain("bubble-content]:bg-secondary");
  expect(grey).not.toContain("bg-tint");
  expect(mine).not.toContain("bg-tint");
});

it("shows a File Name as a label, never as Markdown, and opens the correct file", () => {
  const name = "[x](https:evil.example) *b* <img src=x> 🦆.pdf";
  const text = `**See** ${name} and ${name}, not \`${name}\``;
  const [one, two, three] = [...text.matchAll(/\[x\]/g)].map((m) => m.index);
  const onOpenFile = vi.fn();
  const { container } = render(
    <ChatMessage
      sender="user"
      text={text}
      fileNames={[
        { id: "a", name, at: [one!, three!] },
        { id: "b", name, at: [two!] },
      ]}
      onOpenFile={onOpenFile}
    />,
  );
  expect(container.querySelector("a,img,em")).toBeNull();
  expect(container.querySelector("strong")!.textContent).toBe("See");
  expect(container.textContent).toBe(`See ${name} and ${name}, not ${name}`);
  const labels = screen.getAllByRole("button", { name });
  expect(labels).toHaveLength(2);
  fireEvent.click(labels[1]!);
  fireEvent.keyDown(labels[0]!, { key: "Enter" });
  expect(onOpenFile.mock.calls).toEqual([["b"], ["a"]]);
  // A copied part has the name only.
  expect(readPart(container.querySelector("p")!)).toMatchObject({ html: expect.not.stringMatching(/svg|button/) });
});

it("copies a file name as text in the rich text", () => {
  const name = "a_b_ *c* [x](https://a.co) <b> `d` a@b.co.pdf";
  const html = renderHtml(escapeMarkdown(name), { allowHtml: false });
  const box = document.createElement("div");
  box.innerHTML = html;
  expect(box.textContent.trim()).toBe(name);
  expect(box.querySelector("a,em,code,b")).toBeNull();
});

it("keeps older text and renders new Markdown as the reply changes", () => {
  const thread = (text: string, streaming: boolean) => (
    <>
      <ChatMessage sender="bot" text="**Earlier**" />
      <ChatMessage sender="bot" text={text} streaming={streaming} />
    </>
  );
  const { rerender } = render(thread("First", true));
  expect(screen.getByText("First")).toBeTruthy();
  rerender(thread("First and **last**", true));
  expect(screen.getByText("last").tagName).toBe("STRONG");
  rerender(thread("Complete", false));
  expect(screen.queryByText("last")).toBeNull();
  expect(screen.getByText("Complete")).toBeTruthy();
  expect(screen.getByText("Earlier").tagName).toBe("STRONG");
});

it("places the Bot avatar beside the reply and separates the name from the time", () => {
  const header = { name: "Research Bot", character: "research-bot" as const, meta: "09:12" };
  const { container } = render(<ChatMessage sender="bot" header={header} text="Prices changed." />);
  expect(screen.getByText("· 09:12")).toBeTruthy();
  const avatar = container.querySelector('[data-slot="duck-avatar"]');
  expect(avatar?.getAttribute("width")).toBe("32");
  expect(avatar?.parentElement?.getAttribute("data-slot")).toBe("chat-message");
});

it("shows App logos only in ordinary message text", () => {
  const text = "Ask @Google Calendar and @Gmail. `@Gmail` [@Gmail](https://example.org) a@Gmail.com @Gmail.pdf @Gmail";
  const { container } = render(
    <ChatMessage sender="user" text={text} fileNames={[{ id: "f", name: "@Gmail", at: [text.lastIndexOf("@")] }]} />,
  );
  expect(container.querySelectorAll('[data-slot="app-logo"]')).toHaveLength(2);
  expect(container.textContent).toContain("Ask @Google Calendar and @Gmail.");
});
