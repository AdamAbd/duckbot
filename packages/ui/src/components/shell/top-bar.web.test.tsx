// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { TopBar } from "./top-bar.web";

afterEach(cleanup);

it("one pill shows the avatar, the name and the Model, and opens the Bot Panel", () => {
  const open = vi.fn();
  render(
    <TopBar
      identity={{
        name: "Chief of Staff",
        characters: ["chief-of-staff"],
        detail: "Gemini 3 Pro · Backup",
        logo: "gemini",
        state: "waiting",
        onSelect: open,
      }}
    />,
  );
  const pill = screen.getByRole("button", { name: "Chief of Staff Gemini 3 Pro · Backup" });
  expect(pill.querySelector('[data-slot="duck-avatar"]')?.getAttribute("data-state")).toBe("waiting");
  expect(pill.querySelector('[data-slot="app-logo"]')).toBeTruthy();
  fireEvent.click(pill);
  expect(open).toHaveBeenCalledOnce();
});

it("a Group shows two avatars and its number of Bots. It has no Bot Panel, so the pill is not a button", () => {
  render(<TopBar identity={{ name: "Launch team", characters: ["research-bot", "code-bot"], detail: "3 Bots" }} />);
  expect(document.querySelectorAll('[data-slot="duck-avatar"]')).toHaveLength(2);
  expect(screen.getByText("3 Bots")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("a Channel shows its name without an avatar", () => {
  render(<TopBar identity={{ name: "pricing-desk" }} />);
  expect(screen.getByText("pricing-desk")).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
});

it("a page shows its title and its own actions, without History and More", () => {
  render(<TopBar title="Tasks" actions={<button type="button">New task</button>} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tasks");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["New task"]);
});

it("shows only the actions that the page gives", () => {
  const work = vi.fn();
  render(<TopBar onWork={work} workOpen />);
  const button = screen.getByRole("button", { name: "Work", expanded: true });
  fireEvent.click(button);
  expect(work).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "More" })).toBeNull();
});

it("shows the view switch of a page before the title", () => {
  render(<TopBar title="Tasks" leading={<span>Views</span>} actions={<button type="button">New task</button>} />);
  const title = screen.getByRole("heading", { level: 1 });
  expect(screen.getByText("Views").compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
