/** One set of checks for `LimitMeter`, on web and on native. */
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { LimitMeterProps } from "../components/shell/limit-meter.types";

const base = { name: "5-hour", label: "Codex 5-hour limit", detail: "Resets 13:00" };

export function limitMeterSuite(platform: string, LimitMeter: ComponentType<LimitMeterProps>) {
  afterEach(cleanup);
  const red = () => document.querySelector(".text-destructive");

  describe(`${platform}: LimitMeter`, () => {
    it("gives the percent left as text and to a screen reader", () => {
      const { container } = render(<LimitMeter {...base} left={67} evenLeft={56} warning="May run out 12:30" />);
      expect(container.textContent).toBe("5-hour67% leftResets 13:00May run out 12:30");
      const bar = screen.getByRole("meter", { name: "Codex 5-hour limit" });
      expect(bar.getAttribute("aria-valuenow")).toBe("67");
      expect(bar.getAttribute("aria-valuetext")).toBe("67% left");
      expect(bar.children).toHaveLength(2);
      expect(screen.getByText("May run out 12:30").className).toContain("text-warning");
      expect(red()).toBeNull();
    });

    it("is red only at zero", () => {
      const { container, rerender } = render(<LimitMeter {...base} left={0} evenLeft={56} />);
      expect(red()).not.toBeNull();
      expect(container.textContent).toBe("5-hour0% leftResets 13:00");
      rerender(<LimitMeter {...base} left={1} />);
      expect(red()).toBeNull();
    });

    it("has no number and no bar value after a reset", () => {
      const { container } = render(<LimitMeter {...base} left={null} detail="Waiting for next check" />);
      expect(container.textContent).toBe("5-hourResetWaiting for next check");
      expect(screen.queryByRole("meter")).toBeNull();
    });
  });
}
