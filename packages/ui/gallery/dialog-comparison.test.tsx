// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { dialogs, makeDialog } from "./dialog-fixture";

afterEach(cleanup);

// jsdom hides [popover] but has no showPopover(). Only expose open content in this fixture.
beforeAll(() => {
  if (typeof HTMLElement.prototype.showPopover === "function") return;
  const style = document.createElement("style");
  style.textContent = '[role="dialog"][popover][data-open] { display: block; }';
  document.head.append(style);
  return () => style.remove();
});

for (const parts of dialogs) {
  describe(parts[0], () => {
    const Example = makeDialog(parts);
    async function open(name: string) {
      const trigger = screen.getByRole("button", { name });
      trigger.focus();
      fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog", { name, description: "Choose a control style." });
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      return trigger;
    }

    function escape() {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", code: "Escape" });
    }

    it.each(["Escape", "Done"])("returns focus after %s and can reopen", async (method) => {
      render(<Example title="Materials" />);
      const trigger = await open("Materials");
      if (method === "Escape") escape();
      else fireEvent.click(screen.getByRole("button", { name: "Done" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.activeElement).toBe(trigger);
      });
      await open("Materials");
    });

    it("closes only the top dialog and restores focus at both levels", async () => {
      render(
        <Example title="Appearance">
          <Example title="Materials" />
        </Example>,
      );
      const outer = await open("Appearance");
      const inner = await open("Materials");
      escape();
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Materials" })).toBeNull();
        expect(screen.getByRole("dialog", { name: "Appearance" })).toBeTruthy();
        expect(document.activeElement).toBe(inner);
      });
      escape();
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.activeElement).toBe(outer);
      });
    });
  });
}
