import type { ProviderProblemCode } from "@duckbot/domain";

/**
 * The problem in a failed answer of a provider, or `null` when the request or the Model is wrong and not
 * the provider. The text helps to select the code. It can quote the key, so nothing else may use it.
 */
export function providerProblem(status: number, text: string): ProviderProblemCode | null {
  if (status === 402 || status === 429) return "limit_reached";
  if (status >= 500) return "unavailable";
  if (status !== 400 && status !== 401 && status !== 403) return null;
  // Anthropic answers 400 without credit, and Google answers 400 for a wrong key.
  if (/credit balance|insufficient[ _](?:quota|credit|funds)|quota exceeded/i.test(text)) return "limit_reached";
  if (status === 401 || /api key not valid|invalid[ _]api[ _]key|incorrect api key/i.test(text)) return "key_refused";
  return status === 403 ? "no_access" : null;
}

/** `fetch` for the Model requests with one key. It reports the first result, and then only a different one. */
export function watchProvider(
  report: (code: ProviderProblemCode | null) => void,
  send: typeof fetch = (url, init) => fetch(url, init),
): typeof fetch {
  let last: ProviderProblemCode | null | undefined;
  const tell = (code: ProviderProblemCode | null) => {
    if (code === last) return;
    last = code;
    report(code);
  };
  return async (url, init) => {
    let res: Response;
    try {
      res = await send(url, init);
    } catch (error) {
      // Stop is not a problem of the provider.
      if (!init?.signal?.aborted) tell("unavailable");
      throw error;
    }
    if (res.ok) tell(null);
    else {
      const code = providerProblem(
        res.status,
        await res
          .clone()
          .text()
          .catch(() => ""),
      );
      if (code) tell(code);
    }
    return res;
  };
}
