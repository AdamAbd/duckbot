/**
 * Instabox HTTP API client (https://instabox.sh/docs/api). BYOK: the User's own API key from
 * Vault, sent as `X-API-Key` only to the Instabox API host. Never logged.
 *
 * Endpoints used: `POST /v1/machines` (create), `GET /v1/machines/{id}`, `PATCH /v1/machines/{id}`
 * (`autoSuspendAfterSeconds`), `POST /v1/machines/{id}/suspend|resume|start` (lifecycle operations,
 * `Idempotency-Key` required), `GET /v1/operations/{id}?wait=`, `POST /v1/machines/{id}/exec`
 * (`{cmd, cwd?, envs?, stdin?, timeoutSeconds?}` -> `{stdout, stderr, exitCode, timedOut,
 * truncated}`; at most 600 s and not streamed, so long Runs start in the background and the
 * harness reads their log by offset).
 */

export class InstaboxError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "InstaboxError";
  }
}

export function isKeyRejected(error: unknown): boolean {
  return (
    error instanceof InstaboxError &&
    (error.status === 401 || (error.status === 403 && error.code !== "template_not_allowed"))
  );
}

export type MachineState = string;

export interface Machine {
  id: string;
  name: string;
  state: MachineState;
  autoSuspendAfterSeconds?: number;
  metadata?: Record<string, string>;
}

export interface Operation {
  id: string;
  machineId: string;
  type: string;
  state: "queued" | "running" | "succeeded" | "failed";
  error: unknown;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  truncated: boolean;
}

export interface InstaboxClientOptions {
  apiKey: string;
  /** Default `https://api.instabox.sh`. E2E points it at the fake. */
  baseUrl?: string;
  fetch?: typeof fetch;
}

export class InstaboxClient {
  private readonly base: string;
  private readonly doFetch: typeof fetch;

  constructor(private readonly options: InstaboxClientOptions) {
    this.base = (options.baseUrl || "https://api.instabox.sh").replace(/\/+$/, "");
    this.doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  }

  private async request<T>(method: string, path: string, body?: unknown, idempotent = false): Promise<T> {
    const headers: Record<string, string> = { "x-api-key": this.options.apiKey, accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotent) headers["idempotency-key"] = crypto.randomUUID();
    const res = await this.doFetch(`${this.base}${path}`, {
      method,
      redirect: "manual",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      let code: string | null = null;
      try {
        const err = (await res.json()) as { error?: { code?: string } | string; code?: string };
        code = typeof err.error === "object" ? (err.error?.code ?? null) : (err.code ?? null);
      } catch {
        // no JSON body
      }
      // Fixed sentence: the body can quote input.
      throw new InstaboxError(`Instabox request failed (${res.status})`, res.status, code);
    }
    return (await res.json()) as T;
  }

  createMachine(input: {
    name: string;
    templateId?: string;
    autoSuspendAfterSeconds?: number;
    metadata?: Record<string, string>;
    secrets?: "all" | string[];
  }): Promise<Operation> {
    return this.request("POST", "/v1/machines", input, true);
  }

  getMachine(id: string): Promise<Machine> {
    return this.request("GET", `/v1/machines/${encodeURIComponent(id)}`);
  }

  updateMachine(id: string, patch: { autoSuspendAfterSeconds?: number; metadata?: Record<string, string> }) {
    return this.request<Machine>("PATCH", `/v1/machines/${encodeURIComponent(id)}`, patch, true);
  }

  suspend(id: string): Promise<Operation> {
    return this.request("POST", `/v1/machines/${encodeURIComponent(id)}/suspend`, undefined, true);
  }

  start(id: string): Promise<Operation> {
    return this.request("POST", `/v1/machines/${encodeURIComponent(id)}/start`, undefined, true);
  }

  resume(id: string): Promise<Operation> {
    return this.request("POST", `/v1/machines/${encodeURIComponent(id)}/resume`, undefined, true);
  }

  operation(id: string, waitSeconds = 0): Promise<Operation> {
    const wait = waitSeconds > 0 ? `?wait=${waitSeconds}s` : "";
    return this.request("GET", `/v1/operations/${encodeURIComponent(id)}${wait}`);
  }

  /** A long poll can return early when the operation changes phase. */
  async waitForSuccess(initial: Operation): Promise<void> {
    let op = initial;
    for (let attempt = 0; attempt < 3 && (op.state === "queued" || op.state === "running"); attempt++) {
      op = await this.operation(initial.id, 10);
    }
    if (op.state !== "succeeded") throw new InstaboxError("Instabox did not complete the operation", 409);
  }

  exec(
    id: string,
    input: { cmd: string; cwd?: string; envs?: Record<string, string>; stdin?: string; timeoutSeconds?: number },
  ): Promise<ExecResult> {
    return this.request("POST", `/v1/machines/${encodeURIComponent(id)}/exec`, input);
  }
}

/** Instabox machine state to the Computer status the screens show. */
export function computerStatusOf(state: MachineState): "creating" | "running" | "paused" | "error" {
  if (state === "running") return "running";
  if (
    state === "creating" ||
    state === "starting" ||
    state === "queued" ||
    state === "resuming" ||
    state === "provisioning"
  )
    return "creating";
  if (state === "suspended" || state === "paused" || state === "stopped" || state === "suspending") return "paused";
  return "error";
}
