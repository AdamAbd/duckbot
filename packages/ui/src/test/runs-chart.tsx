/** One set of checks for `RunsChart`, on web and on native. */
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { RunsChartProps } from "../components/shell/runs-chart.types";

const bars = (values: number[]) =>
  values.map((value, i) => ({ id: `${i}`, label: `D${i}`, value, description: `Day ${i}: ${value} runs` }));

export function runsChartSuite(platform: string, RunsChart: ComponentType<RunsChartProps>) {
  afterEach(cleanup);
  const names = () => screen.getAllByRole("img").map((bar) => bar.getAttribute("aria-label"));
  const heights = () =>
    screen.getAllByRole("img").map((bar) => bar.querySelector<HTMLElement>("[style*=height]")?.style.height ?? "none");

  describe(`${platform}: RunsChart`, () => {
    it("has a text alternative for each day, and a number only on the latest highest bar", () => {
      const { container } = render(
        <RunsChart total="28 runs" period="in the last 4 days" bars={bars([12, 0, 12, 4])} />,
      );
      expect(screen.getByLabelText("Runs for each day")).toBeTruthy();
      expect(names()).toEqual(["Day 0: 12 runs", "Day 1: 0 runs", "Day 2: 12 runs", "Day 3: 4 runs"]);
      expect(heights()).toEqual(["96px", "none", "96px", "32px"]);
      expect(container.textContent).toBe("28 runs in the last 4 daysD0D112D2D3");
    });

    it("keeps a small day visible, and shows no bar without Runs", () => {
      const { rerender } = render(<RunsChart total="" period="" bars={bars([1000, 1])} />);
      expect(heights()).toEqual(["96px", "2px"]);
      rerender(<RunsChart total="0 runs" period="today" bars={bars([0])} />);
      expect(heights()).toEqual(["none"]);
    });
  });
}
