// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogTitle } from "./alert-dialog.web";
import { Button, ButtonAction } from "./button.web";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Button Loading", () => {
  it("shows the spinner and the loading label, and is busy but not disabled", () => {
    const { container } = render(
      <Button loading loadingLabel="Connecting…">
        Connect
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Connecting…" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(container.querySelector('[data-slot="spinner"]')).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Connecting…");
  });

  it("is not dimmed when the caller also disables it", () => {
    render(
      <Button loading disabled>
        Save
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Loading");
  });

  it("locks at once and shows the spinner only after 0.3 s", () => {
    vi.useFakeTimers();
    const view = (loading: boolean) => (
      <Button loading={loading} loadingLabel="Saving…">
        Save
      </Button>
    );
    const { rerender } = render(view(false));
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("aria-busy")).toBe(false);
    rerender(view(true));
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("aria-busy")).toBe("true");
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy();
    rerender(view(false));
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("aria-busy")).toBe(false);
  });

  it("sends nothing on a click or Enter while it waits, also inside a form", async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <input aria-label="Name" />
        <Button type="submit" loading onClick={onClick}>
          Save
        </Button>
      </form>,
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByRole("button"));
    await user.keyboard("{Enter}");
    await user.type(screen.getByRole("textbox"), "a{Enter}");
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("stops a second click that arrives before the parent sets `loading`", async () => {
    const onClick = vi.fn();
    render(
      <Button loading={false} onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("shows only the spinner in an icon button and keeps a name", () => {
    render(
      <Button size="icon" aria-label="Add" loading loadingLabel="Adding…">
        <i data-testid="plus" />
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Adding…" })).toBeTruthy();
    expect(screen.queryByTestId("plus")).toBeNull();
  });

  it("keeps an Alert Dialog open while its action waits", () => {
    const onOpenChange = vi.fn();
    render(
      <AlertDialog open onOpenChange={onOpenChange}>
        <AlertDialogContent>
          <AlertDialogTitle>Remove?</AlertDialogTitle>
          <AlertDialogAction loading loadingLabel="Removing…">
            Remove
          </AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Removing…" }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

it("does not change a Button without `loading`", () => {
  const onClick = vi.fn();
  render(<Button onClick={onClick}>Save</Button>);
  const button = screen.getByRole("button");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(2);
  expect(button.innerHTML).toBe("Save");
  expect(screen.queryByRole("status")).toBeNull();
});

it("gives the 44 px dialog button its three tones", () => {
  render(
    <>
      <ButtonAction>Save</ButtonAction>
      <ButtonAction tone="secondary">Cancel</ButtonAction>
      <ButtonAction tone="danger">Delete</ButtonAction>
    </>,
  );
  for (const [name, variant] of [
    ["Save", "default"],
    ["Cancel", "outline"],
    ["Delete", "danger"],
  ]) {
    const button = screen.getByRole("button", { name });
    expect(button.dataset.variant).toBe(variant);
    expect(button.className).toContain("h-11");
  }
});
