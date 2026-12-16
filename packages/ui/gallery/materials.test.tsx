// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { Materials } from "./materials";
afterEach(cleanup);
it.each(["Radix UI", "Base UI", "UI SDK"])("%s controls the shared material and respects disabled state", (name) => {
  const { rerender } = render(<Materials />);
  const control = screen.getByRole("switch", { name: name + " Solid controls" });
  const check = (value: boolean) => {
    for (const item of screen.getAllByRole("switch"))
      expect(item.getAttribute("aria-checked") ?? String((item as HTMLInputElement).checked)).toBe(String(value));
  };
  check(false);
  fireEvent.click(control);
  check(true);
  fireEvent.click(control);
  check(false);
  rerender(<Materials disabled />);
  fireEvent.click(control);
  check(false);
});
