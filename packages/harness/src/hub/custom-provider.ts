import { type CustomProviderField, CustomModelId, MAX_VENDOR_MODELS, SecretBinding } from "@duckbot/domain";
import { type AddressCheck, isPublicAddress, readBody } from "../proactivity/watch-page";

/** The connection test of a custom provider (M36-5). It saves nothing, and its errors hold no text of the provider. */

const TIMEOUT_MS = 10_000;
/** A list of 1000 Models with all their details is smaller. */
const MAX_BYTES = 5_000_000;

export const NOT_PUBLIC = "Use a public address that starts with https://.";
export const NO_ANSWER = "We can’t reach this address. Check it and try again.";
export const KEY_REFUSED = "This key was refused. Check it and try again.";

/** Nothing was saved. `message` is a fixed sentence. */
export class ConnectionProblem extends Error {
  constructor(
    readonly field: CustomProviderField,
    message: string,
  ) {
    super(message);
    this.name = "ConnectionProblem";
  }
}

export interface ConnectionOptions extends AddressCheck {
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** The form of an address that Duck Bot saves. The DNS check comes before each request. */
export function normalAddress(text: string): string {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new ConnectionProblem("address", NOT_PUBLIC);
  }
  if (url.search || url.hash || url.username || url.password || !providerBinding(url.href))
    throw new ConnectionProblem("address", NOT_PUBLIC);
  return url.href.replace(/\/+$/, "");
}

/** Vault sends the key only to this host and port. */
export function providerBinding(baseUrl: string): SecretBinding | null {
  const binding = { host: new URL(baseUrl).host, header: "authorization", scheme: "Bearer " };
  return SecretBinding.safeParse(binding).data ?? null;
}

/** `fetch` for a custom provider: a check of the address before each request, and no redirect. */
export function providerFetch({ fetch: send = (url, init) => fetch(url, init), ...check }: ConnectionOptions) {
  return (async (input, init) => {
    const url = new Request(input).url;
    if (!(await isPublicAddress(url, check))) throw new ConnectionProblem("address", NOT_PUBLIC);
    init?.signal?.throwIfAborted();
    return send(url, { ...init, redirect: "manual" });
  }) as typeof fetch;
}

/**
 * `providerFetch` for a turn. An address that does not answer, or that is private now, is an answer with status 503: the
 * Backup Model then takes the turn, and the provider shows its problem.
 */
export function providerTurnFetch(options: ConnectionOptions): typeof fetch {
  const send = providerFetch(options);
  return (async (input, init) => {
    try {
      return await send(input, init);
    } catch (error) {
      // Stop is not a problem of the provider.
      init?.signal?.throwIfAborted();
      // The client of the vendor sends a request again after 503. A private address does not get better.
      const headers = { "x-should-retry": String(!(error instanceof ConnectionProblem)) };
      return Response.json({ error: { message: "unavailable" } }, { status: 503, headers });
    }
  }) as typeof fetch;
}

interface Answer {
  status: number;
  /** `undefined`: the answer is not JSON. */
  json: unknown;
}

async function ask(url: string, key: string, options: ConnectionOptions, body?: string): Promise<Answer> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await providerFetch(options)(url, {
      method: body ? "POST" : "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${key}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body } : {}),
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
    const text = new TextDecoder().decode(await readBody(res, MAX_BYTES));
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, json };
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error instanceof ConnectionProblem ? error : new ConnectionProblem("address", NO_ANSWER);
  }
}

function listed(json: unknown): string[] | null {
  const data = Array.isArray(json) ? json : (json as { data?: unknown } | null | undefined)?.data;
  if (!Array.isArray(data)) return null;
  const ids = data.flatMap((m: { id?: unknown } | null) => CustomModelId.safeParse(m?.id).data ?? []);
  return [...new Set(ids)].slice(0, MAX_VENDOR_MODELS);
}

/** The Model IDs of the provider. `null`: it gives no list. */
export async function listProviderModels(
  baseUrl: string,
  key: string,
  options: ConnectionOptions,
): Promise<string[] | null> {
  const { status, json } = await ask(`${baseUrl}/models`, key, options);
  if (status === 401) throw new ConnectionProblem("key", KEY_REFUSED);
  // A redirect can go to another host, so the key does not follow it.
  if (status >= 300 && status < 400) throw new ConnectionProblem("address", NO_ANSWER);
  return status === 200 ? listed(json) : null;
}

/**
 * Asks for the list of Models, and then sends an empty chat request. The second request finds a refused key when the
 * list is public or absent. It has no Model and no message, so the provider has nothing to answer and nothing to bill.
 */
export async function testConnection(
  baseUrl: string,
  key: string,
  options: ConnectionOptions,
): Promise<string[] | null> {
  const models = await listProviderModels(baseUrl, key, options);
  const { status, json } = await ask(`${baseUrl}/chat/completions`, key, options, "{}");
  if (status === 401 || status === 403) throw new ConnectionProblem("key", KEY_REFUSED);
  // Without a list, only an answer in JSON shows that this address is an API and not a web page.
  const answers = models !== null || (json !== undefined && status < 500 && status !== 404 && status !== 405);
  if (!answers || (status >= 300 && status < 400)) throw new ConnectionProblem("address", NO_ANSWER);
  return models;
}
