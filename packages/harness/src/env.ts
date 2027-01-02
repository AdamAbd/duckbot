/**
 * Bindings the harness needs. `apps/web/cloudflare.config.ts` declares them; `apps/web` passes its
 * `Env` to the Durable Object classes exported from this package.
 */
export interface HarnessEnv {
  /** D1: auth tables and the `bots` directory (@duckbot/db/d1). */
  DB: D1Database;
  /** KV: Coding Agent vendor policy, remote Model catalog, feature flags, WebSocket tickets. */
  KV: KVNamespace;
  /** R2: Skill files, attachments, Activity Log archives. */
  R2: R2Bucket;
  BACKUPS?: R2Bucket;
  INSTALLATION_ID?: string;

  BotAgent: DurableObjectNamespace;
  UserHub: DurableObjectNamespace;
  DesktopRelay: DurableObjectNamespace;
  GroupDO: DurableObjectNamespace;
  ChannelDO: DurableObjectNamespace;

  /** `development` enables the dev Vault key and dev auth secret fallbacks. */
  ENVIRONMENT?: string;
  E2E_SHORT_REMOVAL?: string;
  /**
   * Built-in Vault master key, base64 of 32 bytes. Production reads it from Cloudflare Secrets
   * Store (`VAULT_MASTER_KEY_STORE`); local dev may set it in `.dev.vars` or use the dev key.
   */
  VAULT_MASTER_KEY?: string;
  VAULT_MASTER_KEY_STORE?: { get(): Promise<string> };

  /**
   * Model routing. `MODEL_BASE_URL` (dev/test) sends every Model call to one OpenAI-compatible
   * base URL, for example `emulate` at `http://localhost:4014/v1`. Otherwise `AI_GATEWAY_URL`
   * (`https://gateway.ai.cloudflare.com/v1/<account>/<gateway>`) uses the path of the vendor in AI
   * Gateway. Otherwise, or without a documented path, each vendor's own endpoint is used. The
   * protocol and the path of each vendor: `turn/model-router.ts`.
   */
  MODEL_BASE_URL?: string;
  AI_GATEWAY_URL?: string;
  /** Secret: the token of an AI Gateway that needs authentication. It goes only to `AI_GATEWAY_URL`. */
  AI_GATEWAY_TOKEN?: string;
  /** Address of the remote Model catalog file. Empty = only the snapshot in `@duckbot/domain`. */
  MODEL_CATALOG_URL?: string;

  /** `on` enables the Echo Model (`duckbot-echo`) and dev echo tools. Never in production. */
  ECHO_MODEL?: string;
  /** `on` allows `http://localhost` for Infisical and MCP servers (development and E2E only). */
  ALLOW_INSECURE_LOCALHOST?: string;
  /** Composio API origin. Default `https://backend.composio.dev`; E2E points it at a fake. */
  COMPOSIO_API_URL?: string;
  /** Development and E2E only: catalog MCP servers are at `<base>/<app>/mcp` in place of the addresses of the vendors. */
  APP_MCP_BASE_URL?: string;
  /** GitHub API and raw origins for Skill installs. Defaults are the public GitHub hosts. */
  GITHUB_API_URL?: string;
  GITHUB_RAW_URL?: string;
  /** Instabox API origin (Computer). Default `https://api.instabox.sh`; E2E points it at the fake. */
  INSTABOX_API_URL?: string;
  /** Telegram Bot API origin. Default `https://api.telegram.org`; dev/E2E point it at the fake. */
  TELEGRAM_API_URL?: string;
  SYNTHETIC_SCREEN?: string;
  /** Public origin of the Worker, used for webhook URLs shown to the User. */
  PUBLIC_URL?: string;

  /** Web Push VAPID keys (secrets) and contact subject. Dev uses fixed dev-only keys. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Production Worker identity for Android delivery. */
  FCM_PROJECT_ID?: string;
  FCM_PROVIDER?: string;
  FCM_OIDC?: OidcTokenBinding;
  /** Only local development accepts a short-lived FCM access token. */
  FCM_DEV_PROJECT_ID?: string;
  FCM_DEV_ACCESS_TOKEN?: string;

  /**
   * M8 Email Surface. `EMAIL_DOMAIN` empty = off. `EMAIL` is the Cloudflare Email Service
   * `send_email` binding (production only). `EMAIL_PROVIDER`: `cloudflare`, `resend` (BYOK),
   * `fake` (dev/E2E KV outbox). `EMAIL_REQUIRE_AUTH=on` refuses mail without passing
   * SPF/DKIM/DMARC outside production (production always requires it).
   */
  EMAIL_DOMAIN?: string;
  EMAIL?: SendEmail;
  EMAIL_PROVIDER?: string;
  EMAIL_REQUIRE_AUTH?: string;

  /** Vectorize index for Long-term Memory (M2). Optional until then. */
  VECTORIZE?: VectorizeIndex;
}
