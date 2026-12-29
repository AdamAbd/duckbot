// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform, type Platform } from "@duckbot/data";
import type { PictureView } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient } from "../settings/test-utils";
import { MadePictures } from "./made-pictures";

const FILE = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "picture-00000000.png",
  mime: "image/png" as const,
  size: 4,
  width: 1536,
  height: 1024,
};
const READY: PictureView = {
  id: "pic_1",
  state: "ready",
  width: 300,
  height: 200,
  file: FILE,
  vendor: "openai",
  edit: false,
  message: null,
  attempt: 1,
};
const MAKING: PictureView = { ...READY, state: "making", file: null };
const FAILED: PictureView = { ...MAKING, state: "failed", message: "The service did not answer." };

beforeEach(() => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:picture");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(pictures: PictureView[], { archived = false, platform = {} as Partial<Platform> } = {}) {
  const makePictureAgain = vi.fn(async () => MAKING);
  const closePicture = vi.fn(async () => ({ ok: true }));
  const chatFile = vi.fn(async () => new Blob(["1234"], { type: "image/png" }));
  const client = fakeClient({ makePictureAgain, closePicture, chatFile });
  const navigate = vi.fn();
  const page = (list: PictureView[]): ReactNode => (
    <Providers client={client}>
      <Toaster />
      <PlatformProvider platform={{ ...createBrowserPlatform(), ...platform }}>
        <NavigationProvider value={{ pathname: "/chat/cos", search: {}, hash: "", navigate, back: () => {} }}>
          <MadePictures bot={archived ? undefined : "cos"} place="group:g1" pictures={list} />
        </NavigationProvider>
      </PlatformProvider>
    </Providers>
  );
  const { rerender, container } = render(page(pictures));
  return {
    makePictureAgain,
    closePicture,
    chatFile,
    navigate,
    change: (list: PictureView[]) => rerender(page(list)),
    frame: () => container.querySelector<HTMLElement>('[data-slot="chat-picture"] > div')!.style.cssText,
  };
}

it("keeps the frame when the picture replaces it, and shows who gets the description", async () => {
  const { change, frame, chatFile } = show([MAKING]);
  expect(screen.getByRole("status").textContent).toBe("Making the image…");
  expect(screen.getByText("OpenAI gets your description.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  const before = frame();
  expect(before).toContain("width: 360px");
  expect(before).toContain("360 / 240");
  change([READY]);
  expect((await screen.findByRole("img", { name: "Picture" })).getAttribute("src")).toBe("blob:picture");
  expect(frame()).toBe(before);
  expect(screen.getByText("Made with OpenAI")).toBeTruthy();
  expect(chatFile).toHaveBeenCalledExactlyOnceWith("group:g1", FILE.id);
});

it("says when the vendor also gets a picture", () => {
  show([{ ...MAKING, vendor: "google", edit: true }]);
  expect(screen.getByText("Google gets your picture and description.")).toBeTruthy();
  // A Group shows only the end of the call.
  cleanup();
  show([
    { ...READY, vendor: "google", edit: true },
    { ...FAILED, id: "pic_2", vendor: "google", edit: true },
  ]);
  expect(screen.getByText("Google got your picture.")).toBeTruthy();
  expect(screen.getByText("The service did not answer. Vendor: Google.")).toBeTruthy();
});

it("downloads the picture, opens it, and makes it again with one press", async () => {
  const saveFile = vi.fn(async () => true);
  const { makePictureAgain } = show([READY], { platform: { kind: "desktop", saveFile } });
  await screen.findByRole("img", { name: "Picture" });
  fireEvent.click(screen.getByRole("button", { name: "Download: Picture" }));
  await waitFor(() =>
    expect(saveFile).toHaveBeenCalledExactlyOnceWith({
      filename: FILE.name,
      mimeType: "image/png",
      content: expect.any(Blob),
    }),
  );
  const again = screen.getByRole("button", { name: "Make again: Picture" });
  fireEvent.click(again);
  await waitFor(() => expect(makePictureAgain).toHaveBeenCalledExactlyOnceWith("cos", "pic_1", 1));
  fireEvent.click(screen.getByRole("button", { name: "Open Picture" }));
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("shows the earlier picture during `Make again`, with `Stop`", async () => {
  const { closePicture } = show([{ ...READY, state: "making", attempt: 2 }]);
  expect(await screen.findByRole("img", { name: "Picture" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Making the image…");
  expect(screen.queryByRole("button", { name: "Make again: Picture" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop: Picture" }));
  await waitFor(() => expect(closePicture).toHaveBeenCalledExactlyOnceWith("cos", "pic_1"));
});

it("keeps the picture and says why a new one did not come", async () => {
  show([{ ...READY, attempt: 2, message: "The service did not answer." }]);
  expect(await screen.findByRole("img", { name: "Picture" })).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("The service did not answer.");
  // The failed call can be with another vendor than the picture.
  expect(screen.queryByText("Made with OpenAI")).toBeNull();
});

it("numbers more pictures", () => {
  show([1, 2, 3, 4].map((n) => ({ ...MAKING, id: `pic_${n}` })));
  expect(screen.getAllByRole("status")).toHaveLength(4);
  expect(screen.getAllByText("OpenAI gets your description.")).toHaveLength(4);
});

it("offers `Try again` after a failure, and not after a refusal", async () => {
  const { makePictureAgain, change } = show([FAILED]);
  expect(screen.getByText("The image was not made")).toBeTruthy();
  expect(screen.getByText("The service did not answer.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(makePictureAgain).toHaveBeenCalledExactlyOnceWith("cos", "pic_1", 1));
  const message = "OpenAI declined it: violence. Change the description and send it again.";
  const refused = { ...FAILED, state: "refused" as const, message };
  change([refused, { ...refused, id: "pic_2" }]);
  // One request for two pictures: one card.
  expect(screen.getAllByText("This image can’t be made")).toHaveLength(1);
  expect(screen.getByText(message)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("offers `Choose Model` and `Not now` without an Image Model", async () => {
  const { closePicture, navigate } = show([{ ...MAKING, state: "no_model", vendor: null, attempt: 0 }]);
  expect(screen.getByText("Choose an image Model first")).toBeTruthy();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Choose Model", "Not now"]);
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() => expect(closePicture).toHaveBeenCalledExactlyOnceWith("cos", "pic_1"));
  fireEvent.click(screen.getByRole("button", { name: "Choose Model" }));
  expect(navigate.mock.lastCall![0]).toMatchObject({ pathname: "/chat/cos", search: { settings: "models" } });
});

it("tells which Image Model stopped, and opens its choice (#271)", async () => {
  const message = "OpenAI stopped gpt-image-2 on 10 February 2027. Choose a different model.";
  const { navigate } = show([{ ...MAKING, state: "no_model", message }]);
  expect(screen.getByText(message)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Choose Model" }));
  expect(navigate.mock.lastCall![0]).toMatchObject({ search: { settings: "models", slot: "image" } });
});

it("offers the choice below a picture when `Make again` found no Model (#271)", async () => {
  const message = "OpenAI does not offer gpt-image-2 now. Choose a different model.";
  const { navigate } = show([{ ...READY, message, attempt: 2 }]);
  expect(await screen.findByRole("img", { name: "Picture" })).toBeTruthy();
  expect(screen.getAllByText(message)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Choose Model" }));
  expect(navigate.mock.lastCall![0]).toMatchObject({ search: { settings: "models", slot: "image" } });
});

it("keeps only `Download` in an archived conversation", async () => {
  show([READY, { ...FAILED, id: "pic_2" }, { ...MAKING, id: "pic_3", state: "no_model", vendor: null }], {
    archived: true,
  });
  await screen.findByRole("img", { name: "Picture" });
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Open Picture",
    "Download: Picture",
  ]);
});
