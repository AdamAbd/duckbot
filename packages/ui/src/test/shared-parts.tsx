/** One set of checks for the shared parts, on web and on native. Each platform gives its own files. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { ThreadCardProps } from "../components/card/thread-card.types";
import type { ErrorCardProps } from "../components/chat/chat-cards.types";
import type { DeskCardProps } from "../components/desk/desk-card.types";
import type { ActionBarProps } from "../components/page/action-bar.types";
import type { DetailHeaderProps, LogoTileProps } from "../components/page/detail-header.types";
import type { FilterMenuProps } from "../components/page/filter-menu.types";
import type { InlineEmptyProps } from "../components/page/inline-empty.types";
import type { GroupHeaderProps, ListSectionProps } from "../components/page/page.types";
import type { AlertProps } from "../components/ui/alert.types";
import type { CountBadgeProps } from "../components/ui/count-badge.types";
import type { ListCardProps, ListRowProps, SectionHeaderProps } from "../components/list/list.types";

export interface SharedParts {
  ActionBar: ComponentType<ActionBarProps>;
  Alert: ComponentType<AlertProps>;
  AlertDescription: ComponentType<{ children?: ReactNode }>;
  AlertTitle: ComponentType<{ children?: ReactNode }>;
  Card: ComponentType<{ children?: ReactNode }>;
  CountBadge: ComponentType<CountBadgeProps>;
  DeskCard: ComponentType<DeskCardProps>;
  DetailHeader: ComponentType<DetailHeaderProps>;
  ErrorCard: ComponentType<ErrorCardProps>;
  FilterMenu: ComponentType<FilterMenuProps>;
  GroupHeader: ComponentType<GroupHeaderProps>;
  InlineEmpty: ComponentType<InlineEmptyProps>;
  ListCard: ComponentType<ListCardProps>;
  ListRow: ComponentType<ListRowProps>;
  ListSection: ComponentType<ListSectionProps>;
  LogoTile: ComponentType<LogoTileProps>;
  SectionHeader: ComponentType<SectionHeaderProps>;
  ThreadCard: ComponentType<ThreadCardProps>;
}

const CARD = ["rounded-surface", "border", "bg-card", "shadow-solid-card"];
const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);
const classes = (el: Element | null) => (el?.getAttribute("class") ?? "").split(" ");

export function sharedPartsSuite(platform: string, p: SharedParts) {
  afterEach(cleanup);

  describe(`${platform}: cards and lists`, () => {
    it("gives each card the same surface", () => {
      const { container } = render(
        <>
          <p.Card>One</p.Card>
          <p.ThreadCard title="Two" />
          <p.ErrorCard title="Three" description="No answer." />
          <p.ListCard>
            <p.ListRow title="Four" />
          </p.ListCard>
        </>,
      );
      expect(container.children).toHaveLength(4);
      for (const card of container.children) expect(classes(card)).toEqual(expect.arrayContaining(CARD));
    });

    it("puts related rows in one card with a line between two rows only", () => {
      const { container } = render(
        <p.ListSection legend="Providers" items={["a", "b", "c"].map((id) => ({ id, title: id }))} />,
      );
      expect(screen.getAllByRole("list")).toHaveLength(1);
      expect(screen.getAllByRole("listitem")).toHaveLength(3);
      expect(container.querySelectorAll(".bg-divider")).toHaveLength(2);
      expect(screen.getByRole("heading").textContent).toBe("Providers");
    });

    it("shows an icon, a title, a description, a value and one control", () => {
      const onAction = vi.fn();
      render(
        <p.ListRow
          media={<i data-testid="icon" />}
          title="OpenAI"
          description="Your key"
          value="3 of 4 on"
          actions={<button onClick={onAction}>Open</button>}
        />,
      );
      for (const text of ["OpenAI", "Your key", "3 of 4 on"]) expect(screen.getByText(text)).toBeTruthy();
      expect(screen.getByTestId("icon")).toBeTruthy();
      fireEvent.click(screen.getByText("Open"));
      expect(onAction).toHaveBeenCalledOnce();
    });

    it("opens from the full row, and orange shows only for `warning`", () => {
      const onSelect = vi.fn();
      const { rerender } = render(<p.ListRow title="OpenAI" value="3 on" chevron onSelect={onSelect} />);
      const row = screen.getByRole("button");
      // The mock draws each Pressable as a <button>, so check the role that Android reads.
      if (platform === "native") expect(row.getAttribute("role")).toBe("button");
      fireEvent.click(row);
      expect(onSelect).toHaveBeenCalledOnce();
      expect(document.querySelector(".text-warning")).toBeNull();
      rerender(<p.ListRow title="OpenAI" value="Needs your Approval" valueTone="warning" />);
      expect(document.querySelector(".text-warning")?.textContent).toBe("Needs your Approval");
    });

    it("locks the full row and announces its action while it waits", () => {
      const onSelect = vi.fn();
      render(
        <p.ListRow
          title="Log out"
          description="Only on this device"
          loading
          loadingLabel="Logging out…"
          onSelect={onSelect}
        />,
      );
      const row = screen.getByRole("button", { name: "Logging out…" });
      expect(row.textContent).toContain("Logging out…");
      fireEvent.click(row);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("colors only the status text of an error", () => {
      render(
        <>
          <p.ErrorCard title="Couldn't finish" description="Notion did not answer." />
          <p.Alert variant="destructive">
            <p.AlertTitle>Key rejected</p.AlertTitle>
            <p.AlertDescription>Update it.</p.AlertDescription>
          </p.Alert>
        </>,
      );
      expect(classes(screen.getByText("Couldn't finish"))).toContain("text-destructive");
      for (const text of ["Notion did not answer.", "Update it."])
        expect(screen.getByText(text).closest(".text-destructive")).toBeNull();
    });
  });

  describe(`${platform}: buttons of chat and Desk cards`, () => {
    it("starts at the left, with the main action first", () => {
      render(<p.ThreadCard title="Plan" primaryAction={{ label: "Go" }} secondaryAction={{ label: "Change" }} />);
      expect(buttons()).toEqual(["Go", "Change"]);
      expect(document.querySelector(".justify-end")).toBeNull();
      cleanup();
      const { rerender } = render(<p.ErrorCard title="Failed" description="No answer." onRetry={() => undefined} />);
      expect(buttons()).toEqual(["Try again"]);
      // Work that cannot start again, for example an email Run.
      rerender(<p.ErrorCard title="Failed" description="No answer." />);
      expect(screen.queryByRole("button")).toBeNull();
    });

    it.each([
      ["needs-you", ["Run now", "Skip"]],
      ["done", ["Open chat", "Got it"]],
      ["expired", ["Open chat", "Got it"]],
      ["proposal", ["Approve", "Deny"]],
      ["usage", ["Change limit", "Got it"]],
    ] as const)("keeps both actions of a %s Desk card, with a 16 px title", (kind, labels) => {
      render(<p.DeskCard kind={kind} bot="Code Bot" character="code-bot" source="Now" title="Tests" body="Passed" />);
      expect(buttons()).toEqual(labels);
      expect(classes(screen.getByText("Tests"))).toContain("text-base");
      expect(screen.getByText("Passed")).toBeTruthy();
      expect(screen.queryByText("Expired") !== null).toBe(kind === "expired");
    });
  });

  it(`${platform}: shows a failed answer on the Desk card and keeps its buttons`, () => {
    render(
      <p.DeskCard kind="needs-you" bot="Code Bot" character="code-bot" source="Now" title="Tests" error="Try again." />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Try again.");
    expect(buttons()).toEqual(["Run now", "Skip"]);
  });

  describe(`${platform}: the filter menu`, () => {
    it("has all groups in one menu, and tells each selection", async () => {
      const onBot = vi.fn();
      const onType = vi.fn();
      render(
        <p.FilterMenu
          label="Filter Desk"
          groups={[
            {
              label: "Bot",
              options: [
                { value: "all", label: "All bots" },
                { value: "code-bot", label: "Code Bot", character: "code-bot" },
              ],
              value: "code-bot",
              onValueChange: onBot,
            },
            { label: "Type", options: [{ value: "routine", label: "Routines" }], value: "all", onValueChange: onType },
          ]}
        />,
      );
      const open = () => {
        const button = screen.getByRole("button", { name: "Filter Desk" });
        if (platform === "web") fireEvent.keyDown(button, { key: "Enter" });
        fireEvent.click(button);
      };
      open();
      for (const text of ["Bot", "All bots", "Code Bot", "Type"]) expect(await screen.findByText(text)).toBeTruthy();
      fireEvent.click(screen.getByText("Routines"));
      expect(onType).toHaveBeenCalledWith("routine");
      expect(onBot).not.toHaveBeenCalled();
    });
  });

  describe(`${platform}: headers and small parts`, () => {
    it("shows the counts", () => {
      render(
        <>
          <p.CountBadge count={3} />
          <p.CountBadge count={140} />
          <p.SectionHeader title="Connected" count={4} action={<button>Add</button>} />
          <p.GroupHeader label="Needs you" count={2} size="lg" />
          <p.GroupHeader label="Done" count={0} />
        </>,
      );
      for (const text of ["3", "99+", "2", "Add"]) expect(screen.getByText(text)).toBeTruthy();
      expect(screen.queryByText("0")).toBeNull();
      expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Connected 4", "Needs you", "Done"]);
      expect(classes(screen.getByText("Needs you"))).toContain("text-lg");
    });

    it("shows a logo tile, the name, one line, and one action in both layouts", () => {
      for (const layout of ["row", "stacked"] as const) {
        render(
          <p.DetailHeader
            layout={layout}
            media={<p.LogoTile name="linear" size={56} />}
            title="Linear"
            description="Connected"
            action={<button>More</button>}
          />,
        );
        for (const text of ["L", "Linear", "Connected", "More"]) expect(screen.getByText(text)).toBeTruthy();
        cleanup();
      }
    });

    it("shows an empty state with one action, and an action bar", () => {
      const onRetry = vi.fn();
      render(
        <>
          <p.InlineEmpty title="No match" description="Try another word." icon={<i data-testid="icon" />} tile>
            <button onClick={onRetry}>Try again</button>
          </p.InlineEmpty>
          <p.ActionBar>
            <button>Try in chat</button>
          </p.ActionBar>
        </>,
      );
      fireEvent.click(screen.getByText("Try again"));
      expect(onRetry).toHaveBeenCalledOnce();
      for (const text of ["No match", "Try another word.", "Try in chat"]) expect(screen.getByText(text)).toBeTruthy();
      expect(classes(screen.getByTestId("icon").parentElement)).toContain("shadow-solid-raised");
    });
  });
}
