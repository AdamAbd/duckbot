// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, type ReactElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { Sources } from "../chat/chat-notices.web";
import { ListRow } from "../list/list.web";
import { StatusLayout } from "../shell/status-layout.web";
import { AttachmentTrigger } from "./attachment.web";
import { Badge } from "./badge.web";
import { BreadcrumbLink } from "./breadcrumb.web";
import { BubbleContent } from "./bubble.web";
import { Button } from "./button.web";
import { ButtonGroupText } from "./button-group.web";
import { Combobox, ComboboxInput } from "./combobox.web";
import { Item } from "./item.web";
import { Marker } from "./marker.web";
import { PaginationLink } from "./pagination.web";
import {
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuSubButton,
  SidebarProvider,
} from "./sidebar.web";

afterEach(cleanup);

const link = <a href="/desk" className="own" />;
const PARTS: [slot: string, own: ReactElement, asLink: ReactElement][] = [
  ["button", <Button>Desk</Button>, <Button render={link}>Desk</Button>],
  ["badge", <Badge>Desk</Badge>, <Badge render={link}>Desk</Badge>],
  ["item", <Item>Desk</Item>, <Item render={link}>Desk</Item>],
  ["bubble-content", <BubbleContent>Desk</BubbleContent>, <BubbleContent render={link}>Desk</BubbleContent>],
  ["marker", <Marker>Desk</Marker>, <Marker render={link}>Desk</Marker>],
  [
    "attachment-trigger",
    <AttachmentTrigger>Desk</AttachmentTrigger>,
    <AttachmentTrigger render={link}>Desk</AttachmentTrigger>,
  ],
  ["breadcrumb-link", <BreadcrumbLink>Desk</BreadcrumbLink>, <BreadcrumbLink render={link}>Desk</BreadcrumbLink>],
  ["", <ButtonGroupText>Desk</ButtonGroupText>, <ButtonGroupText render={link}>Desk</ButtonGroupText>],
  [
    "sidebar-group-label",
    <SidebarGroupLabel>Desk</SidebarGroupLabel>,
    <SidebarGroupLabel render={link}>Desk</SidebarGroupLabel>,
  ],
  [
    "sidebar-group-action",
    <SidebarGroupAction>Desk</SidebarGroupAction>,
    <SidebarGroupAction render={link}>Desk</SidebarGroupAction>,
  ],
  [
    "sidebar-menu-button",
    <SidebarMenuButton>Desk</SidebarMenuButton>,
    <SidebarMenuButton render={link}>Desk</SidebarMenuButton>,
  ],
  [
    "sidebar-menu-action",
    <SidebarMenuAction>Desk</SidebarMenuAction>,
    <SidebarMenuAction render={link}>Desk</SidebarMenuAction>,
  ],
  [
    "sidebar-menu-sub-button",
    <SidebarMenuSubButton>Desk</SidebarMenuSubButton>,
    <SidebarMenuSubButton render={link}>Desk</SidebarMenuSubButton>,
  ],
];

it.each(PARTS)("gives one link with the look of the part: %s", async (slot, own, asLink) => {
  const first = render(<SidebarProvider>{own}</SidebarProvider>);
  const look = first.container.firstElementChild!.firstElementChild!.className.split(" ");
  first.unmount();

  render(<SidebarProvider>{asLink}</SidebarProvider>);
  const element = screen.getByRole("link", { name: "Desk" });
  expect(element.tagName).toBe("A");
  expect(element.parentElement!.children).toHaveLength(1);
  expect(element.children).toHaveLength(0);
  expect(screen.queryByRole("button")).toBeNull();
  expect(element.getAttribute("href")).toBe("/desk");
  for (const wrong of ["role", "type", "disabled", "aria-disabled", "tabindex"])
    expect(element.hasAttribute(wrong), wrong).toBe(false);
  expect(element.getAttribute("data-slot") ?? "").toBe(slot);
  expect(new Set(element.className.split(" "))).toEqual(new Set([...look, "own"]));
  await userEvent.tab();
  expect(document.activeElement).toBe(element);
});

it("keeps the refs, and runs the handler of the link before that of the part", () => {
  const order: string[] = [];
  const outer = createRef<HTMLButtonElement>();
  const inner = createRef<HTMLAnchorElement>();
  render(
    <Button
      ref={outer}
      onClick={() => order.push("part")}
      render={
        <a
          href="/desk"
          ref={inner}
          onClick={(event) => {
            event.preventDefault();
            order.push("link");
          }}
        />
      }
    >
      Desk
    </Button>,
  );
  const element = screen.getByRole("link");
  expect(outer.current).toBe(element);
  expect(inner.current).toBe(element);
  fireEvent.click(element);
  expect(order).toEqual(["link", "part"]);
});

it("submits a form with a Button that has no type", () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Button>Save</Button>
    </form>,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it("opens a list row with one button", () => {
  const onSelect = vi.fn();
  render(<ListRow title="Desk" onSelect={onSelect} />);
  const row = screen.getByRole("button", { name: "Desk" });
  expect(row.dataset.slot).toBe("item");
  expect(row.getAttribute("type")).toBe("button");
  fireEvent.click(row);
  expect(onSelect).toHaveBeenCalledTimes(1);
});

it("keeps the slot and the current page of a page number", () => {
  render(
    <PaginationLink href="/2" isActive>
      2
    </PaginationLink>,
  );
  const page = screen.getByRole("link", { name: "2" });
  expect(page.dataset).toMatchObject({ slot: "pagination-link", active: "true", variant: "outline", size: "icon" });
  expect(page.getAttribute("aria-current")).toBe("page");
});

it("gives the Combobox one trigger button, which can be disabled", () => {
  const view = (disabled: boolean) => (
    <Combobox items={["a"]}>
      <ComboboxInput disabled={disabled} />
    </Combobox>
  );
  const { container, rerender } = render(view(false));
  expect(container.querySelectorAll("button")).toHaveLength(1);
  const trigger = container.querySelector("button")!;
  expect(trigger.type).toBe("button");
  expect(trigger.disabled).toBe(false);
  expect(trigger.querySelectorAll("svg")).toHaveLength(1);
  rerender(view(true));
  expect(container.querySelector("button")!.disabled).toBe(true);
});

it("gives the same links in the server HTML and in the first client render", async () => {
  const page = (
    <SidebarProvider>
      {PARTS.map(([slot, own, asLink]) => (
        <div key={slot}>
          {own}
          {asLink}
        </div>
      ))}
      <Sources sources={[{ id: "1", kind: "web", label: "Docs", href: "https://example.test" }]} />
      <StatusLayout status={404} title="Page not found" description="Go home." />
      <StatusLayout status={500} title="Something went wrong" description="Try again." />
    </SidebarProvider>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.append(container);
  const html = container.innerHTML;
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const recovered = vi.fn();
  const root = await act(async () => hydrateRoot(container, page, { onRecoverableError: recovered }));
  expect(recovered).not.toHaveBeenCalled();
  expect(errors.mock.calls).toEqual([]);
  expect(container.innerHTML).toBe(html);
  errors.mockRestore();
  act(() => root.unmount());
  container.remove();
});
