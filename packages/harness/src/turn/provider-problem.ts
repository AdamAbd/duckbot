import type { ProviderProblemCode } from "@duckbot/domain";

/**
 * The problem in a failed answer of a provider, or `null` when the request or the Model is wrong and not
 * the provider. The text helps to select the code. It can quote the key, so nothing else may use it.
 */
export function classifyProviderFailure(status: number, text: string): ProviderProblemCode | null {
  if (status === 402 || status === 429) return "limit_reached";
  if (status >= 500) return "unavailable";
  if (status !== 400 && status !== 401 && status !== 403) return null;
  // The provider declined the content of one request. OpenRouter answers 403 for it.
  if (/content_policy_violation|moderation_blocked|flagged_input|"error_type":\s*"refusal"/.test(text)) return null;
  // Anthropic answers 400 without credit, and Google answers 400 for a wrong key. ElevenLabs answers 401 for a used
  // quota, and for a key without the right.
  if (/credit balance|insufficient[ _](?:quota|credit|funds)|quota[ _]exceeded/i.test(text)) return "limit_reached";
  if (/missing_permissions/.test(text)) return "no_access";
  if (status === 401 || /api key (?:not valid|expired)|invalid[ _]api[ _]key|incorrect api key/i.test(text))
    return "key_refused";
  // OpenAI refuses one Model with 403. The other Models of the provider work.
  return status === 403 && !/access to (?:the )?model/i.test(text) ? "no_access" : null;
}

/**
 * `fetch` for the Model requests with one key. It reports each result, because other requests with the same
 * key can run at the same time. `null` is a request that the provider accepted.
 */
export function watchProvider(
  report: (code: ProviderProblemCode | null) => void,
  send: typeof fetch = (url, init) => fetch(url, init),
): typeof fetch {
  return async (url, init) => {
    let res: Response;
    try {
      res = await send(url, init);
    } catch (error) {
      // Stop is not a problem of the provider.
      if (!init?.signal?.aborted) report("unavailable");
      throw error;
    }
    if (res.ok) report(null);
    else {
      const text = res.clone().text();
      const code = classifyProviderFailure(res.status, await text.catch(() => ""));
      if (code) report(code);
    }
    return res;
  };
}
