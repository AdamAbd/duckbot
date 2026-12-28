// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, fakeClient, stubDom } from "../settings/test-utils";
import { NewOverlay, type NewKind } from "./new-dialog";

const OTHER = { ...BOT, id: "bot_2", slug: "research-bot", name: "Research Bot" };
const navigate = vi.fn();

function open(kind: NewKind, methods: Parameters<typeof fakeClient>[0] = {}) {
  render(
    <Providers client={fakeClient({ listBots: async () => [BOT, OTHER], ...methods })}>
      <NavigationProvider value={{ pathname: "/tasks", search: { new: kind }, hash: "", navigate, back: vi.fn() }}>
        <NewOverlay />
      </NavigationProvider>
    </Providers>,
  );
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const select = async (name: string) => fireEvent.click(await screen.findByRole("checkbox", { name }));

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  navigate.mockReset();
});

it("New Group needs two Bots, says so, and opens the new Group", async () => {
  const createGroup = vi.fn(async () => ({ id: "grp_9" }) as never);
  open("group", { createGroup });
  expect(screen.getByRole("dialog", { name: "New Group" })).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByText("Select two or more Bots.")).toBeTruthy();
  type("Group name", " Launch team ");
  await select(BOT.name);
  expect(button("Create Group").disabled).toBe(true);
  await select(OTHER.name);
  fireEvent.click(button("Create Group"));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/groups/grp_9"));
  expect(createGroup).toHaveBeenCalledExactlyOnceWith({ name: "Launch team", bots: [BOT.slug, OTHER.slug] });
});

it("New Channel needs one Bot, says so, and sends the optional description", async () => {
  const createChannel = vi.fn(async () => ({ slug: "pricing-desk" }) as never);
  open("channel", { createChannel });
  expect(screen.getByRole("dialog", { name: "New Channel" })).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByText("Select one or more Bots.")).toBeTruthy();
  type("Channel name", "Pricing desk");
  await screen.findByRole("checkbox", { name: BOT.name });
  expect(button("Create Channel").disabled).toBe(true);
  await select(BOT.name);
  type("Description (optional)", "Price checks");
  fireEvent.click(button("Create Channel"));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/channels/pricing-desk"));
  expect(createChannel).toHaveBeenCalledExactlyOnceWith({
    name: "Pricing desk",
    description: "Price checks",
    bots: [BOT.slug],
  });
});

it("stays open with the entries and the reason after a failure", async () => {
  const createGroup = vi.fn(async () => Promise.reject(new ApiError(409, "conflict", "You have too many Groups")));
  open("group", { createGroup });
  type("Group name", "Launch team");
  await select(BOT.name);
  await select(OTHER.name);
  fireEvent.click(button("Create Group"));
  expect(await screen.findByText("You have too many Groups")).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Group name").value).toBe("Launch team");
  expect(navigate).not.toHaveBeenCalled();
});

it("says when the User has too few Bots for a Group", async () => {
  open("group", { listBots: async () => [BOT] });
  expect(await screen.findByText("You have too few Bots. Make a new Bot first.")).toBeTruthy();
});

it("offers Retry when the Bots do not load", async () => {
  const listBots = vi.fn(async () => Promise.reject(new ApiError(400, "bad_request", "No")));
  open("group", { listBots });
  expect(await screen.findByText("Could not load your Bots")).toBeTruthy();
  listBots.mockResolvedValue([BOT, OTHER] as never);
  fireEvent.click(button("Retry"));
  expect(await screen.findByRole("checkbox", { name: BOT.name })).toBeTruthy();
});
