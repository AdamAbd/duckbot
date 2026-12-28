import { AGENT_VAULT_ALLOWED_SERVICE_TYPES, type InfisicalConfig } from "@duckbot/domain";

/**
 * User-owned Infisical backend (Vault v2, ADR 0008), behind the same Vault interface as the
 * built-in Vault. REST only, with an injectable `fetch` (tests use a fake server).
 *
 * - Login: `POST /api/v1/auth/universal-auth/login` `{clientId, clientSecret}` -> `{accessToken, expiresIn}`.
 * - Read: `GET /api/v4/secrets/{name}?projectId&environment&secretPath` -> `{secret:{secretValue}}`.
 * - Write: `POST /api/v4/secrets/{name}` `{projectId, environment, secretPath, secretValue}`
 *   (on 400/409 "exists": `PATCH` the same path).
 * - Delete: `DELETE /api/v4/secrets/{name}` `{projectId, environment, secretPath}`.
 * - Agent Vault (M3 seam): `POST /api/v1/agent-vault/sessions` for outbound tool HTTP from a
 *   Computer or Desktop. Only `http` services: never Database or SSH (AGENTS.md).
 *
 * Secret values returned by `getSecretValue` must go straight to one outbound request.
 */

export class InfisicalError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "InfisicalError";
  }
}

/** Longest wait for one answer. A timeout is not a success: the change can be done or not. */
const TIMEOUT_MS = 10_000;

interface InfisicalAnswer {
  ok: boolean;
  status: number;
  /** Null when the body is not JSON. Never put it in an error or a log. */
  body: unknown;
}

/** Where the values are. Two connections with the same source read the same Secrets. */
export function infisicalSource(
  config: Pick<InfisicalConfig, "siteUrl" | "projectId" | "environment" | "secretPath">,
): string {
  const site = new URL(config.siteUrl).href.replace(/\/$/, "");
  const folder = config.secretPath.replace(/(.)\/+$/, "$1");
  return JSON.stringify([site, config.projectId, config.environment, folder]);
}

export interface InfisicalClientOptions {
  config: Pick<InfisicalConfig, "siteUrl" | "clientId" | "projectId" | "environment" | "secretPath">;
  clientSecret: string;
  fetch?: typeof fetch;
  /** Allow `http://localhost` (development and tests only). */
  allowInsecureLocalhost?: boolean;
  now?: () => number;
  timeoutMs?: number;
}

export function assertInfisicalSiteUrl(siteUrl: string, allowInsecureLocalhost: boolean): void {
  const url = new URL(siteUrl);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol === "https:") return;
  if (url.protocol === "http:" && local && allowInsecureLocalhost) return;
  throw new InfisicalError("Infisical must use HTTPS", 400);
}

export interface AgentVaultService {
  type: string;
  name: string;
  hostPattern: string;
  allowedMethods?: string[];
  /** Name of the Infisical Secret injected as a bearer credential. */
  secretName: string;
}

export class InfisicalClient {
  private token: { value: string; expiresAt: number } | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly base: string;
  private readonly now: () => number;

  constructor(private readonly options: InfisicalClientOptions) {
    assertInfisicalSiteUrl(options.config.siteUrl, options.allowInsecureLocalhost === true);
    this.base = options.config.siteUrl.replace(/\/$/, "");
    this.fetchImpl = options.fetch ?? ((i, init) => fetch(i, init));
    this.now = options.now ?? Date.now;
  }

  private async send(path: string, init: RequestInit): Promise<InfisicalAnswer> {
    try {
      const res = await this.fetchImpl(`${this.base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? TIMEOUT_MS),
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        // `body` stays null.
      }
      return { ok: res.ok, status: res.status, body };
    } catch (error) {
      // The original message can have the address.
      const slow = (error as { name?: unknown } | null)?.name === "TimeoutError";
      throw slow
        ? new InfisicalError("Infisical did not answer. Try again.", 504)
        : new InfisicalError("Could not reach Infisical. Try again.", 502);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now() + 30_000) return this.token.value;
    const res = await this.send("/api/v1/auth/universal-auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: this.options.config.clientId, clientSecret: this.options.clientSecret }),
    });
    if (!res.ok) throw new InfisicalError(`Infisical login failed (${res.status})`, res.status);
    const body = res.body as { accessToken?: string; expiresIn?: number } | null;
    if (!body?.accessToken) throw new InfisicalError("Infisical login returned no token", 502);
    this.token = { value: body.accessToken, expiresAt: this.now() + (body.expiresIn ?? 600) * 1000 };
    return body.accessToken;
  }

  private async request(method: string, path: string, body?: unknown): Promise<InfisicalAnswer> {
    const token = await this.accessToken();
    return this.send(path, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  private scope() {
    const c = this.options.config;
    return { projectId: c.projectId, environment: c.environment, secretPath: c.secretPath };
  }

  /** Check the connection (login only). */
  async verify(): Promise<void> {
    this.token = null;
    await this.accessToken();
  }

  async getSecretValue(name: string): Promise<string> {
    const q = new URLSearchParams(this.scope());
    const res = await this.request("GET", `/api/v4/secrets/${encodeURIComponent(name)}?${q.toString()}`);
    if (res.status === 404) throw new InfisicalError("Secret not found in Infisical", 404);
    if (!res.ok) throw new InfisicalError(`Infisical read failed (${res.status})`, res.status);
    const body = res.body as { secret?: { secretValue?: string } } | null;
    const value = body?.secret?.secretValue;
    if (typeof value !== "string") throw new InfisicalError("Infisical returned no value", 502);
    return value;
  }

  /** Without `overwrite`, a Secret that is there already stays as it is, and this throws. */
  async setSecretValue(name: string, value: string, { overwrite = true } = {}): Promise<void> {
    const path = `/api/v4/secrets/${encodeURIComponent(name)}`;
    const body = { ...this.scope(), secretValue: value };
    let res = await this.request("POST", path, body);
    if (!overwrite && (res.status === 400 || res.status === 409))
      throw new InfisicalError("This Infisical project has a different Secret with this name.", 409);
    if (res.status === 400 || res.status === 409) res = await this.request("PATCH", path, body);
    if (!res.ok) throw new InfisicalError(`Infisical write failed (${res.status})`, res.status);
  }

  async deleteSecret(name: string): Promise<void> {
    const res = await this.request("DELETE", `/api/v4/secrets/${encodeURIComponent(name)}`, this.scope());
    // 404: it is gone already, for example after a timeout.
    if (res.ok || res.status === 404) return;
    throw new InfisicalError(
      res.status === 401 || res.status === 403
        ? "Infisical refused to delete it. Check the permissions of your Machine Identity."
        : `Infisical delete failed (${res.status})`,
      // Never 400 or 404: for the app, that is a wrong request or a Secret that does not exist.
      502,
    );
  }

  /**
   * M3 seam: an Agent Vault proxy session for outbound tool HTTP on a Computer or Desktop.
   * Rejects any service type except `http` (never Database or SSH). Returns the one-time
   * session token: hand it to the executor, never to the Model.
   */
  async createAgentVaultSession(input: {
    projectId: string;
    label: string;
    ttlSeconds: number;
    services: AgentVaultService[];
  }): Promise<{ sessionToken: string }> {
    for (const s of input.services) {
      if (!(AGENT_VAULT_ALLOWED_SERVICE_TYPES as readonly string[]).includes(s.type)) {
        throw new InfisicalError(`Agent Vault service type "${s.type}" is not allowed`, 400);
      }
    }
    const services = [];
    for (const s of input.services) {
      services.push({
        type: "http",
        name: s.name,
        hostPattern: s.hostPattern,
        allowedMethods: s.allowedMethods ?? ["GET", "POST", "PUT", "PATCH", "DELETE"],
        credential: { type: "bearer", value: await this.getSecretValue(s.secretName) },
      });
    }
    const res = await this.request("POST", "/api/v1/agent-vault/sessions", {
      projectId: input.projectId,
      ttl: input.ttlSeconds,
      label: input.label,
      metadata: {},
      services,
    });
    if (!res.ok) throw new InfisicalError(`Agent Vault session failed (${res.status})`, res.status);
    const body = res.body as { token?: string; sessionToken?: string; session?: { token?: string } } | null;
    const token = body?.sessionToken ?? body?.token ?? body?.session?.token;
    if (!token) throw new InfisicalError("Agent Vault returned no session token", 502);
    return { sessionToken: token };
  }
}
