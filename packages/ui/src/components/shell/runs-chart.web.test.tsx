// @vitest-environment jsdom
import { runsChartSuite } from "../../test/runs-chart";
import { RunsChart } from "./runs-chart.web";

runsChartSuite("web", RunsChart);
