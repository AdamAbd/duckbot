import { afterEach, expect, it, vi } from "vite-plus/test";
import { createDecisionAdapter } from "../turn/decision-model";
import { DECISION_TIMEOUT_MS, decideGroupBots, SURE } from "./decide-bots";

const KEY = "sample-openrouter-key-0001";
const members = [
  { slug: "chief-of-staff", name: "Chief of Staff", description: "" },
  { slug: "research-bot", name: "Research Bot", description: "I find sources." },
  { slug: "code-bot", name: "Code Bot", description: "" },
];

afterEach(() => void vi.useRealTimers());

function ask(respond: (init: RequestInit) => Response | Promise<Response>, signal = new AbortController().signal) {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const usage: Array<[number, number]> = [];
  const adapter = createDecisionAdapter(
    { baseURL: "https://models.test/v1", model: "typesafe/jev-1.16", headers: { "x-extra": "yes" } },
    {
      apiKey: KEY,
      fetch: async (url, init) => {
        requests.push({ url: new Request(url).url, init: init! });
        return respond(init!);
      },
    },
  );
  const result = decideGroupBots(adapter, "Find sources on pricing", members, {
    signal,
    onUsage: (u) => void usage.push([u.promptTokens, u.completionTokens]),
  });
  return { requests, usage, result };
}
const yes = (...answers: unknown[]) =>
  Response.json({
    model: "typesafe/jev-1.16",
    answers: Object.fromEntries(
      answers.map((a, i) => [`bot_${i + 1}`, typeof a === "number" ? { type: "noul", noul: a } : a]),
    ),
    usage: { input_tokens: 40, output_tokens: 3 },
  });

it("asks one yes or no question for each Bot, and returns the Bots with a sure yes", async () => {
  const { requests, usage, result } = ask(() => yes(0.02, 0.97, SURE));
  expect(await result).toEqual(["research-bot", "code-bot"]);
  expect(usage).toEqual([[40, 3]]);
  expect(requests).toHaveLength(1);
  const { url, init } = requests[0]!;
  expect(url).toBe("https://models.test/v1/decisions");
  expect(init.redirect).toBe("manual");
  expect(init.headers).toMatchObject({ authorization: `Bearer ${KEY}`, "x-extra": "yes" });
  const body = JSON.parse(init.body as string);
  expect(body.model).toBe("typesafe/jev-1.16");
  expect(body.state.message).toBe("Find sources on pricing");
  expect(body.state.bots.bot_2).toEqual({ name: "Research Bot", description: "I find sources." });
  expect(Object.keys(body.questions)).toEqual(["bot_1", "bot_2", "bot_3"]);
  expect(body.questions.bot_1.type).toBe("noul");
  expect(init.body).not.toContain(KEY);
});

it.each([
  ["is not sure about one Bot", [0.05, 0.95, 0.5]],
  ["selects no Bot", [0.1, 0.2, 0.3]],
])("does not decide when the Model %s", async (_name, answers) => {
  const { usage, result } = ask(() => yes(...answers));
  expect(await result).toBeNull();
  expect(usage).toEqual([[40, 3]]);
});

it("ignores an answer about a Bot that is not in the Group", async () => {
  const { result } = ask(() => yes(0, 1, 0, 1));
  expect(await result).toEqual(["research-bot"]);
});

it.each([
  ["a refusal", { type: "refusal" }],
  ["a probability above 1", { type: "noul", noul: 7 }],
  ["a different type", { type: "choice", choice: "research-bot", probabilities: {}, confidence: 1 }],
])("fails for %s, and counts its tokens", async (_name, answer) => {
  const { usage, result } = ask(() => yes(0, 1, answer));
  await expect(result).rejects.toThrow();
  expect(usage).toEqual([[40, 3]]);
});

it("fails for a missing answer", async () => {
  await expect(ask(() => yes(0, 1)).result).rejects.toThrow();
});

it("fails without the text of the provider", async () => {
  const { result } = ask(() => new Response(`Wrong key ${KEY}`, { status: 401 }));
  await expect(result).rejects.toThrow(/^Decision request failed: 401$/);
  await expect(ask(() => new Response("<html>")).result).rejects.toThrow("Decision answer is not valid");
});

it("stops the request after the time limit, and after a stop", async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  const hang = (init: RequestInit) => {
    signals.push(init.signal!);
    return new Promise<Response>(() => {});
  };
  const late = expect(ask(hang).result).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(DECISION_TIMEOUT_MS);
  await late;
  const stop = new AbortController();
  const stopped = expect(ask(hang, stop.signal).result).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(1);
  stop.abort();
  await stopped;
  expect(signals.map((s) => s.aborted)).toEqual([true, true]);
});
