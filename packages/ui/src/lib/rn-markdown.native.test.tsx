// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../test/rn-mock.native"));
vi.mock("react-native-svg", () => import("../test/native-mocks").then((m) => m.svg));
vi.mock("uniwind", () => import("../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-safe-area-context", () => import("../test/native-mocks").then((m) => m.safeArea));

const { NativeMarkdown } = await import("./rn-markdown");

afterEach(cleanup);

describe("NativeMarkdown", () => {
  it("renders selectable Bot and User paragraphs", () => {
    render(<NativeMarkdown source="Hello from Bot" />);
    const botParagraph = screen.getByText("Hello from Bot");
    expect(botParagraph.getAttribute("data-selectable")).toBe("true");

    cleanup();
    render(<NativeMarkdown source="Hello from User" inverted />);
    const userParagraph = screen.getByText("Hello from User");
    expect(userParagraph.getAttribute("data-selectable")).toBe("true");
  });

  it("gives Bot inline code and fenced code blocks distinct contrast from bg-secondary", () => {
    render(<NativeMarkdown source={"Use `npm test` now.\n\n```ts\nconst x = 1;\n```"} />);

    const inlineCode = screen.getByText("npm test");
    expect(inlineCode.className).toContain("bg-card");
    expect(inlineCode.className).not.toContain("bg-muted");

    const fencedCode = screen.getByText("const x = 1;");
    expect(fencedCode.getAttribute("data-selectable")).toBe("true");
    const scrollView = fencedCode.closest('[data-horizontal="true"]');
    expect(scrollView).toBeTruthy();
    expect(scrollView?.className).toContain("bg-card");
    expect(scrollView?.className).toContain("border-border");
    expect(scrollView?.className).not.toContain("bg-muted");
  });

  it("keeps inverted User inline code and fenced code blocks readable", () => {
    render(<NativeMarkdown source={"Run `ls`\n\n```\necho hi\n```"} inverted />);

    const inlineCode = screen.getByText("ls");
    expect(inlineCode.className).toContain("bg-primary-foreground/15");

    const fencedCode = screen.getByText("echo hi");
    const scrollView = fencedCode.closest('[data-horizontal="true"]');
    expect(scrollView?.className).toContain("bg-primary-foreground/15");
  });

  it("uses min-w-6 pr-1 on ordered list markers so multi-digit numbers do not clip", () => {
    const items = Array.from({ length: 12 }, (_, i) => `${i + 1}. Item ${i + 1}`).join("\n");
    render(<NativeMarkdown source={items} />);

    const marker10 = screen.getByText("10.");
    const classes10 = marker10.className.split(/\s+/);
    expect(classes10).toContain("min-w-6");
    expect(classes10).toContain("pr-1");
    expect(classes10).not.toContain("w-6");

    cleanup();
    render(<NativeMarkdown source={"100. Hundredth item"} />);
    const marker100 = screen.getByText("100.");
    expect(marker100.className).toContain("min-w-6");
    expect(marker100.className).toContain("pr-1");
  });
});
