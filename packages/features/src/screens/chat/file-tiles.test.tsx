// @vitest-environment jsdom
import { ApiError, PlatformProvider, createBrowserPlatform, type Platform } from "@duckbot/data";
import type { ChatFile } from "@duckbot/domain";
import { Toaster } from "@duckbot/ui";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient } from "../settings/test-utils";
import { fileMeta } from "./file-content";
import { ChatFilePreview, SentFiles, type PreviewFile } from "./file-tiles";

const PHOTO: ChatFile = { id: "00000000-0000-4000-8000-000000000001", name: "photo.png", mime: "image/png", size: 4 };
const NOTES: ChatFile = { id: "00000000-0000-4000-8000-000000000002", name: "notes.txt", mime: "text/plain", size: 9 };

beforeEach(() => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Files({ files }: { files: ChatFile[] }) {
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  return (
    <>
      <SentFiles place="bot" files={files} states={undefined} onOpen={setPreview} />
      {preview ? <ChatFilePreview place="bot" file={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}
const show = (
  chatFile: (bot: string, id: string) => Promise<Blob>,
  files: ChatFile[],
  platform: Partial<Platform> = {},
) =>
  render(
    <Providers client={fakeClient({ chatFile })}>
      <Toaster />
      <PlatformProvider platform={{ ...createBrowserPlatform(), ...platform }}>
        <Files files={files} />
      </PlatformProvider>
    </Providers>,
  );

it("shows a placeholder, then the picture, and opens it without a second download", async () => {
  const chatFile = vi.fn(async () => new Blob(["1234"], { type: "image/png" }));
  show(chatFile, [PHOTO, NOTES]);
  expect(screen.getByRole("status", { name: "Loading photo.png" })).toBeTruthy();
  const picture = await screen.findByRole("img", { name: "photo.png" });
  expect(picture.getAttribute("src")).toBe("blob:photo");
  fireEvent.click(screen.getByRole("button", { name: "Open photo.png" }));
  await waitFor(() => expect(screen.getByRole("dialog").querySelector("img")).toBeTruthy());
  // A text file loads only for its preview.
  expect(chatFile).toHaveBeenCalledExactlyOnceWith("bot", PHOTO.id);
});

it("says that a picture is not available when it is gone", async () => {
  show(async () => {
    throw new ApiError(404, "not_found", "Not found");
  }, [PHOTO]);
  expect(await screen.findByText("Not available")).toBeTruthy();
});

const openPhoto = async () => {
  await screen.findByRole("img", { name: "photo.png" });
  fireEvent.click(screen.getByRole("button", { name: "Open photo.png" }));
};
const photo = async () => new Blob(["1234"], { type: "image/png" });

it("copies the picture, and says when the browser refuses", async () => {
  const write = vi.fn(async () => {});
  vi.stubGlobal("ClipboardItem", class {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { write } }));
  try {
    show(photo, [PHOTO]);
    await openPhoto();
    fireEvent.click(await screen.findByRole("button", { name: "Copy photo.png" }));
    expect(await screen.findByText("Copied")).toBeTruthy();
    write.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(screen.getByRole("button", { name: "Copy photo.png" }));
    expect(await screen.findByText("Couldn't copy the picture.")).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("hides Copy without a clipboard for pictures, and saves with the platform", async () => {
  const saveFile = vi.fn(async () => true);
  show(photo, [PHOTO], { kind: "desktop", saveFile });
  await openPhoto();
  fireEvent.click(await screen.findByRole("button", { name: "Download photo.png" }));
  expect(await screen.findByText("Saved in Downloads")).toBeTruthy();
  expect(saveFile).toHaveBeenCalledExactlyOnceWith({
    filename: "photo.png",
    mimeType: "image/png",
    content: expect.any(Blob),
  });
  expect(screen.queryByRole("button", { name: "Copy photo.png" })).toBeNull();
});

it("shows a picture that the Bot could not read, and says so", async () => {
  render(
    <Providers client={fakeClient({ chatFile: photo })}>
      <SentFiles place="bot" files={[PHOTO]} states={{ [PHOTO.id]: "missing" }} onOpen={() => {}} />
    </Providers>,
  );
  expect(await screen.findByRole("img", { name: "photo.png" })).toBeTruthy();
  expect(screen.getByText("Not available")).toBeTruthy();
});

it("shows a text file as plain text, and closes", async () => {
  show(async () => new Blob(["<b>hi</b>"], { type: "text/plain" }), [NOTES]);
  fireEvent.click(screen.getByRole("button", { name: "Open notes.txt" }));
  expect(await screen.findByText("<b>hi</b>")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download notes.txt" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("names the type and the size of a file", () => {
  expect(fileMeta({ mime: "text/plain", size: 10 })).toBe("TXT · 1 KB");
  expect(fileMeta({ mime: "application/pdf", size: 1.8 * 1024 * 1024 })).toBe("PDF · 1.8 MB");
});
