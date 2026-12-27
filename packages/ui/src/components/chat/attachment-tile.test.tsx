// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { AttachmentTile } from "./attachment-tile.web";
import { FilePreview } from "./file-preview.web";

afterEach(cleanup);

const file = { id: "a", kind: "file" as const, name: "plan.txt", meta: "TXT · 4 KB" };

it("shows what the Bot could read instead of the size", () => {
  const { rerender } = render(<AttachmentTile attachment={file} onOpen={() => {}} />);
  expect(screen.getByText("TXT · 4 KB")).toBeTruthy();
  rerender(<AttachmentTile attachment={{ ...file, state: "missing" }} onOpen={() => {}} />);
  expect(screen.getByText("Not available")).toBeTruthy();
  // The Bot did not get the file, but the User can still have it.
  expect(screen.getByRole("button", { name: "Open plan.txt" })).toBeTruthy();
  rerender(<AttachmentTile attachment={{ ...file, state: "partial" }} onOpen={() => {}} />);
  expect(screen.getByText("Read in part")).toBeTruthy();
  expect(screen.queryByText("TXT · 4 KB")).toBeNull();
});

it("shows the percentage only when it is known", () => {
  const { rerender } = render(<AttachmentTile attachment={{ ...file, state: "uploading", progress: 62 }} />);
  expect(screen.getByText("Uploading 62%")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("62");
  rerender(<AttachmentTile attachment={{ ...file, state: "uploading" }} />);
  expect(screen.getByText("Uploading…")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
});

it("opens a file, and uploads a failed file again", () => {
  const onOpen = vi.fn();
  const onRetry = vi.fn();
  const { rerender } = render(<AttachmentTile attachment={file} onOpen={onOpen} onRetry={onRetry} />);
  fireEvent.click(screen.getByRole("button", { name: "Open plan.txt" }));
  expect(onOpen).toHaveBeenCalledOnce();
  rerender(<AttachmentTile attachment={{ ...file, state: "error" }} onOpen={onOpen} onRetry={onRetry} />);
  fireEvent.click(screen.getByRole("button", { name: "Try to upload plan.txt again" }));
  expect(onRetry).toHaveBeenCalledOnce();
  expect(onOpen).toHaveBeenCalledOnce();
});

it("keeps the size of a picture tile while the picture loads", () => {
  const picture = { id: "p", kind: "image" as const, name: "photo.png" };
  const { container, rerender } = render(<AttachmentTile attachment={{ ...picture, state: "loading" }} />);
  const size = () => ["h-16", "w-16"].every((c) => container.firstElementChild!.classList.contains(c));
  expect(screen.getByRole("status", { name: "Loading photo.png" })).toBeTruthy();
  expect(size()).toBe(true);
  rerender(<AttachmentTile attachment={{ ...picture, src: "blob:a" }} />);
  expect(screen.getByRole("img", { name: "photo.png" })).toBeTruthy();
  expect(size()).toBe(true);
});

it("shows HTML in a file as text, and closes with Esc", () => {
  const onOpenChange = vi.fn();
  render(
    <FilePreview
      open
      onOpenChange={onOpenChange}
      name="page.txt"
      meta="TXT · 1 KB"
      content={{ kind: "text", text: '<img src=x onerror="alert(1)">', cut: false }}
    />,
  );
  expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeTruthy();
  expect(document.querySelector("img, iframe, object, embed")).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onOpenChange.mock.calls[0]![0]).toBe(false);
});
