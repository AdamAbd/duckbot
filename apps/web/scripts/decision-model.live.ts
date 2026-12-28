import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  BACKGROUND_PRICES,
  COMPARED_DECISION_MODEL,
  compareAt,
  DECISION_SET,
  findLimit,
  MAX_COST,
  planComparison,
  runComparison,
} from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";

/**
 * The paid comparison of the Decision Model with the Background Model, with the code of a Group. Only the owner runs it,
 * with their own key (docs/testing.md "Decision Model comparison"). Without `DECISION_CONFIRM`, it only shows the number
 * of requests and the cost. It saves the answers for the test in CI. It never shows a key.
 */
const FILE = fileURLToPath(
  new URL("../../../packages/harness/src/testing/decision-answers.live.json", import.meta.url),
);
const background = process.env.DECISION_BACKGROUND?.trim() || Object.keys(BACKGROUND_PRICES)[0]!;
const apiKey = process.env.OPENROUTER_API_KEY?.trim() ?? "";
const plan = planComparison(background);
const confirmed = process.env.DECISION_CONFIRM === String(plan.requests);

it("shows the plan", () => {
  console.log(
    [
      `Decision Model: ${COMPARED_DECISION_MODEL}`,
      `Background Model: ${background}`,
      `Requests: ${plan.requests}, never more`,
      `High estimate of the cost: US$${plan.costUsd.toFixed(3)}. The run stops at US$${MAX_COST.toFixed(2)}.`,
      confirmed ? "Confirmed." : `Nothing was sent. To start, set DECISION_CONFIRM=${plan.requests}`,
    ].join("\n"),
  );
  expect(plan.costUsd).toBeLessThan(1);
});

it.runIf(confirmed)(
  "compares the two Models",
  async () => {
    if (!apiKey) throw new Error("Set OPENROUTER_API_KEY first");
    const date = new Date().toISOString().slice(0, 10);
    const run = await runComparison({ background, apiKey, date }, (url, init) => fetch(url, init));
    writeFileSync(FILE, `${JSON.stringify(run.answers, null, 2)}\n`);
    const limit = findLimit(run.answers);
    // Without a limit, show the result of the most careful one.
    const { wrong, wrongBackground, decided } = compareAt(limit ?? 0.99, run.answers);
    console.log(
      [
        `Sent ${run.requests} requests for US$${run.costUsd.toFixed(4)}. Date: ${date}`,
        `Wrong with the Decision Model: ${wrong.length} (${wrong.join(", ") || "none"})`,
        `Wrong with the Background Model: ${wrongBackground.length} (${wrongBackground.join(", ") || "none"})`,
        `The Decision Model decided ${decided} of ${DECISION_SET.length} cases`,
        `Decision requests without an answer: ${run.failed.length}`,
        limit === null ? "FAILED: the slot stays hidden." : `PASSED: the limit for "not sure" is ${limit}.`,
        `Saved: ${FILE}`,
      ].join("\n"),
    );
  },
  600_000,
);
