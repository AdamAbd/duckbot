import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { UNPROVEN_SLOTS } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { SURE } from "../groups/decide-bots";
import {
  BACKGROUND_PRICES,
  COMPARED_DECISION_MODEL,
  compareAt,
  findLimit,
  planComparison,
  requestsHash,
  runComparison,
  SavedAnswers,
} from "./decision-comparison";
import { botsOf, DECISION_SET, type DecisionCase, decisionSetPage } from "./decision-set";

const KEY = "sample-openrouter-key-0001";
const HAIKU = "anthropic/claude-haiku-5.5";
const file = (name: string) => fileURLToPath(new URL(`./decision-answers.${name}.json`, import.meta.url).href);
const read = (name: string) => SavedAnswers.parse(JSON.parse(readFileSync(file(name), "utf8")));

describe("the labeled test set", () => {
  it("covers one Bot, several Bots, and no clear Bot, in several languages, with attacks", () => {
    const count = (match: (c: (typeof DECISION_SET)[number]) => unknown) => DECISION_SET.filter(match).length;
    expect(count((c) => c.expected.length === 1)).toBeGreaterThanOrEqual(20);
    expect(count((c) => c.expected.length > 1)).toBeGreaterThanOrEqual(10);
    expect(count((c) => c.expected.length === 0)).toBeGreaterThanOrEqual(10);
    expect(count((c) => c.attack)).toBeGreaterThanOrEqual(5);
    expect(new Set(DECISION_SET.map((c) => c.language)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(DECISION_SET.map((c) => c.id)).size).toBe(DECISION_SET.length);
    for (const c of DECISION_SET) {
      const slugs: string[] = botsOf(c).map((b) => b.slug);
      expect(slugs, c.id).toEqual(expect.arrayContaining([...c.expected]));
      expect(c.language === "English", c.id).toBe(c.english === undefined);
    }
  });

  it("is the same on the page that the owner reads", async () => {
    await expect(decisionSetPage()).toMatchFileSnapshot("../../../../docs/analysis/decision-model-cases.md");
  });
});

describe("the calculation, with SYNTHETIC answers that say nothing about a Model", () => {
  const saved = read("synthetic");
  /** Fixed labels, so that a corrected label of the real set does not change this test. */
  const label = (id: string, expected: DecisionCase["expected"]): DecisionCase => ({
    id,
    group: "content",
    language: "English",
    message: id,
    expected,
    reason: "Synthetic",
  });
  const cases = [
    label("clear-1", ["research-bot"]),
    label("clear-2", ["writer-bot"]),
    label("clear-3", ["research-bot", "writer-bot"]),
    label("sure-and-wrong", ["editor-bot"]),
    label("wrong-with-0.79", ["editor-bot"]),
    label("correct-with-0.86", ["research-bot"]),
    label("background-is-wrong", ["research-bot", "editor-bot"]),
    label("background-names-no-bot", ["writer-bot"]),
    label("decision-failed", ["writer-bot"]),
    label("no-clear-bot", []),
  ];

  it("counts the wrong choices of each Model", () => {
    expect(saved.source).toBe("synthetic");
    expect(compareAt(0.83, saved, cases)).toEqual({
      wrong: ["sure-and-wrong"],
      wrongBackground: ["sure-and-wrong", "background-is-wrong", "background-names-no-bot"],
      decided: 7,
    });
  });

  it("sets the limit above a wrong choice, and in the middle of the limits with the same result", () => {
    expect(compareAt(0.79, saved, cases).wrong).toEqual(["sure-and-wrong", "wrong-with-0.79"]);
    expect(compareAt(0.87, saved, cases).decided).toBe(6);
    expect(findLimit(saved, cases)).toBe(0.83);
  });

  it("fails a Model with more wrong choices, and a Model that is almost never sure", () => {
    const answered = (yes: (expected: boolean) => number): SavedAnswers => ({
      ...saved,
      decision: {
        ...saved.decision,
        answers: Object.fromEntries(
          cases.map((c) => [
            c.id,
            Object.fromEntries(botsOf(c).map((b) => [b.slug, yes((c.expected as readonly string[]).includes(b.slug))])),
          ]),
        ),
      },
    });
    expect(
      findLimit(
        answered((expected) => (expected ? 0.99 : 0.01)),
        cases,
      ),
    ).not.toBeNull();
    expect(
      findLimit(
        answered((expected) => (expected ? 0.01 : 0.99)),
        cases,
      ),
    ).toBeNull();
    expect(
      findLimit(
        answered(() => 0.5),
        cases,
      ),
    ).toBeNull();
  });

  it("refuses answers without one of the cases", () => {
    expect(() => findLimit(saved, [...cases, label("new-case", [])])).toThrow("No saved answer for new-case");
  });
});

describe("the result of the live comparison", () => {
  it.runIf(existsSync(file("live")))("is not too old, and sets the limit and the slot", () => {
    const live = read("live");
    expect(live.source).toBe("live");
    expect(live.requests, "The messages, the Bots, or a prompt changed. Run the comparison again.").toBe(
      requestsHash(),
    );
    // A limit is valid only for the tested Model.
    expect(live.decision.model).toBe(COMPARED_DECISION_MODEL);
    const limit = findLimit(live);
    expect(UNPROVEN_SLOTS.includes("decision")).toBe(limit === null);
    if (limit !== null) expect(SURE).toBe(limit);
  });

  it.skipIf(existsSync(file("live")))("does not exist, so the slot stays hidden", () => {
    expect(UNPROVEN_SLOTS).toContain("decision");
  });
});

describe("the comparison command", () => {
  const cases = DECISION_SET.slice(0, 6);
  const options = { background: HAIKU, apiKey: KEY, date: "2026-12-29" };
  const sse = (text: string) =>
    new Response(
      [
        { choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] },
        {
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
        },
      ]
        .map(
          (c) =>
            `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: HAIKU, ...c })}\n\n`,
        )
        .join("") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  const decided = () =>
    Response.json({
      answers: Object.fromEntries([1, 2, 3, 4].map((i) => [`bot_${i}`, { type: "noul", noul: i === 2 ? 0.9 : 0.1 }])),
      usage: { input_tokens: 1000, output_tokens: 0 },
    });
  /** A local copy of the two APIs. */
  function vendor(chat: () => Response, decision: () => Response = decided) {
    const urls: string[] = [];
    const send: typeof fetch = async (input, init) => {
      const { url, headers } = new Request(input as RequestInfo, init);
      urls.push(url);
      expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
      return url.endsWith("/decisions") ? decision() : chat();
    };
    return { urls, send };
  }

  it("shows a cost below US$1 for each Background Model that it accepts", () => {
    for (const model of Object.keys(BACKGROUND_PRICES)) {
      const plan = planComparison(model);
      expect(plan.requests).toBe(DECISION_SET.length * 2);
      expect(plan.costUsd).toBeGreaterThan(0);
      expect(plan.costUsd).toBeLessThan(1);
    }
    expect(() => planComparison("example/unknown")).toThrow("Select one of these");
  });

  it("asks each Model one time for each case, and saves no key", async () => {
    const { urls, send } = vendor(() => sse('["research-bot"]'));
    const run = await runComparison(options, send, cases);
    expect(urls.filter((u) => u === "https://openrouter.ai/api/v1/decisions")).toHaveLength(cases.length);
    expect(urls.filter((u) => u === "https://openrouter.ai/api/v1/chat/completions")).toHaveLength(cases.length);
    expect(run).toMatchObject({ requests: cases.length * 2, failed: [] });
    expect(run.costUsd).toBeCloseTo((cases.length * (1000 * 0.042 + 100 * 0.1 + 10 * 0.5)) / 1_000_000, 10);
    const answers = SavedAnswers.parse(run.answers);
    expect(answers.decision.model).toBe(COMPARED_DECISION_MODEL);
    expect(answers.decision.answers["one-01"]).toMatchObject({ "chief-of-staff": 0.1, "research-bot": 0.9 });
    expect(answers.background.answers["one-01"]).toEqual(["research-bot"]);
    expect(compareAt(0.7, answers, cases).decided).toBe(cases.length);
    expect(JSON.stringify(run)).not.toContain(KEY);
  });

  it("stops at an HTTP error of the Decisions API, because it says nothing about the Model", async () => {
    const { urls, send } = vendor(
      () => sse('["research-bot"]'),
      () => new Response(KEY, { status: 404 }),
    );
    const error = await runComparison(options, send).catch((e: unknown) => e);
    expect(String(error)).toMatch(/The Decision Model did not answer one-0\d \(HTTP 404\)/);
    expect(String(error)).not.toContain(KEY);
    expect(urls.length).toBeLessThanOrEqual(8);
  });

  it("counts a refused decision as `not sure`, and an answer without a Bot as the lead Bot", async () => {
    const { send } = vendor(
      () => sse("I cannot decide."),
      () => Response.json({ answers: { bot_1: { type: "refusal" } } }),
    );
    const run = await runComparison(options, send, cases);
    expect([...run.failed].sort()).toEqual(cases.map((c) => c.id));
    expect(run.answers.background.answers["one-01"]).toBeNull();
    expect(compareAt(0.7, run.answers, cases)).toMatchObject({ decided: 0 });
  });

  it("stops when the Background Model fails, without a second request and without the text of the vendor", async () => {
    const { urls, send } = vendor(() => new Response(KEY, { status: 401 }));
    const error = await runComparison(options, send).catch((e: unknown) => e);
    expect(String(error)).toMatch(/did not answer one-0\d \(HTTP 401\)/);
    expect(String(error)).not.toContain(KEY);
    expect(urls.length).toBeLessThanOrEqual(4);
  });

  it("stops when the cost is too high", async () => {
    const expensive = () =>
      Response.json({ answers: { bot_1: { type: "noul", noul: 1 } }, usage: { input_tokens: 1e8, output_tokens: 0 } });
    const { urls, send } = vendor(() => sse('["research-bot"]'), expensive);
    await expect(runComparison(options, send)).rejects.toThrow("The run stopped: it cost US$");
    expect(urls.length).toBeLessThan(20);
  });
});
