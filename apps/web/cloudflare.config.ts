import { spawnSync } from "node:child_process";
import { installation } from "./installation.ts";
import webPackage from "./package.json" with { type: "json" };
import { authProviders, devVar } from "./auth-providers.ts";
import { bindings, defineConfig, exports, triggers } from "cf/config";

/**
 * Worker configuration, read by the Cloudflare Vite plugin (dev/build) and the `cf` CLI
 * (D1 migrations, deploy). Local dev simulates every binding: no Cloudflare login needed.
 *
 * Modes: `development` (`vp dev`), `e2e` (`vp dev --mode e2e`, smoke test), `production`
 * (`vp build`, `cf deploy`). Production resources D1, KV and R2 are
 * provisioned by `cf deploy` from these declarations; secrets are set with
 * `cf workers secrets update` (see apps/web/AGENTS.md "Deploy").
 * The local D1 ID only identifies the simulator inside each installation directory.
 */
export const LOCAL_D1_ID = "00000000-0000-4000-8000-000000000001";
export const D1_MIGRATIONS_DIR = "../../packages/db/migrations/d1";
/** Release builds supply a public version. Source builds identify the checkout when Git is available. */
function releaseVersion() {
  const release = process.env.DUCKBOT_RELEASE_VERSION?.trim();
  if (release) {
    if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(release)) throw new Error("Invalid DUCKBOT_RELEASE_VERSION");
    return release;
  }
  const { version } = webPackage;
  if (version !== "0.0.0") return version;
  const git = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8", cwd: import.meta.dirname });
  return git.status === 0 ? `${version}-dev+${git.stdout.trim()}` : `${version}-dev`;
}

/** Public origin of the deployed app, for Better Auth callbacks. Example: https://duckbot.example.com */
const PUBLIC_URL = process.env.DUCKBOT_PUBLIC_URL ?? "";
/**
 * M8 Email Surface domain (Email Routing + Email Service). Empty = Email is off in production.
 * Bot addresses are `<bot>.<handle>@<domain>`. Dev and E2E use `duckbot.test` and a fake outbox.
 */
const EMAIL_DOMAIN = (process.env.DUCKBOT_EMAIL_DOMAIN ?? "").trim().toLowerCase();
/** `cloudflare` (default) or `resend` (BYOK key in Vault as RESEND_API_KEY). */
const EMAIL_PROVIDER = process.env.DUCKBOT_EMAIL_PROVIDER ?? "cloudflare";
/**
 * The sender of the operator for email about the account, for example a password reset (#218). The domain of the
 * address must be onboarded in Cloudflare Email Service. Empty = no such email, and no `Forgot password?`.
 */
const ACCOUNT_EMAIL_FROM = (process.env.DUCKBOT_ACCOUNT_EMAIL_FROM ?? "").trim();
if (ACCOUNT_EMAIL_FROM && !/^[^\s@<>]+@[^\s@<>]+$/.test(ACCOUNT_EMAIL_FROM))
  throw new Error("DUCKBOT_ACCOUNT_EMAIL_FROM must be one email address, for example no-reply@mail.example.com");
/**
 * Remote Model catalog: new Models and their Effort levels without a deploy. A self-hosted server can
 * set its own address in MODEL_CATALOG_URL. Set but empty = only the snapshot in the build.
 */
const MODEL_CATALOG_URL =
  process.env.MODEL_CATALOG_URL ??
  "https://raw.githubusercontent.com/AdamAbd/duckbot/main/catalog/model-catalog.v1.json";
/** Desktop (Tauri) webview origin and the Desktop/mobile OAuth callback scheme: trusted in every mode. */
const NATIVE_ORIGINS = ["tauri://localhost", "duckbot://"];
const DEV_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3100",
  "http://localhost:1420",
];

/** Non-production text value: process env, then `.dev.vars`, then the fallback. */
const local = (name: string, fallback = "") => process.env[name] ?? devVar(name) ?? fallback;

// Only the operator Worker can use its Android app identity.
function operatorPush(upgrade: boolean) {
  const project = process.env.DUCKBOT_FCM_PROJECT_ID;
  const provider = process.env.DUCKBOT_FCM_PROVIDER;
  const setting = process.env.DUCKBOT_FCM;
  if (setting === "off") {
    if (project || provider) throw new Error("Remove both FCM identifiers before setting DUCKBOT_FCM=off.");
    return {};
  }
  if (setting && setting !== "on") throw new Error("DUCKBOT_FCM must be on or off.");
  if (!project && !provider && !setting) {
    if (upgrade)
      throw new Error("Set DUCKBOT_FCM_PROJECT_ID and DUCKBOT_FCM_PROVIDER or explicitly set DUCKBOT_FCM=off.");
    return {};
  }
  if (!project || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) throw new Error("Invalid DUCKBOT_FCM_PROJECT_ID");
  if (
    !provider ||
    !/^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(
      provider,
    )
  )
    throw new Error("Invalid DUCKBOT_FCM_PROVIDER");
  return {
    FCM_PROJECT_ID: bindings.text(project),
    FCM_PROVIDER: bindings.text(provider),
    FCM_OIDC: bindings.oidcToken({ audience: "https:" + provider, alg: "RS256" }),
  };
}

export default defineConfig(({ mode }) => {
  const { name, worker, legacy, remoteId } = installation();
  const vectorize = process.env.DUCKBOT_VECTORIZE ?? (legacy ? "on" : "off");
  if (vectorize !== "on" && vectorize !== "off") throw new Error("DUCKBOT_VECTORIZE must be on or off.");
  const providers = authProviders(mode ?? "development");
  const isProduction = mode === "production";
  const e2ePreview = mode === "e2e" && process.env.DUCKBOT_E2E_PREVIEW === "1";
  /** Preview E2E shares one build across tests; secret bindings let Miniflare read each server's process.env. */
  const e2eVar = (value: string) => (e2ePreview ? bindings.secret() : bindings.text(value));
  const publicUrl = (process.env.DUCKBOT_PUBLIC_URL ?? PUBLIC_URL).trim();
  const customDomain = (process.env.DUCKBOT_CUSTOM_DOMAIN ?? "").trim().toLowerCase();
  if (isProduction && !publicUrl) {
    throw new Error("DUCKBOT_PUBLIC_URL must be set when mode is production (for example https://duckbot.example.com)");
  }
  // Dev and E2E never call a paid Model: every Model call goes to the local `emulate` server
  // unless MODEL_BASE_URL points elsewhere. Production uses AI Gateway or the vendor.
  const modelBaseUrl = isProduction ? "" : (process.env.MODEL_BASE_URL ?? "http://localhost:4014/v1");

  return {
    worker: {
      name: worker,
      ...(isProduction && customDomain ? { domains: [customDomain] } : {}),
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      // Custom entry so the Worker can export its Durable Object classes.
      entrypoint: "./src/server.ts",
      observability: {
        enabled: true,
        redactQueryString: true,
        logs: { enabled: true, headSamplingRate: 1 },
        issues: { enabled: true },
        traces: { enabled: true, headSamplingRate: 0.05 },
      },
      // M8: one catch-all Email Routing rule (Email Routing allows only 200 rules per domain).
      triggers: [
        triggers.scheduled({ schedule: "17 * * * *" }),
        ...(isProduction && EMAIL_DOMAIN ? [triggers.email({ addresses: [`*@${EMAIL_DOMAIN}`] })] : []),
      ],
      exports: {
        // One per Bot (`userId:botId`): chat socket, turn loop, per-Bot SQLite.
        BotAgent: exports.durableObject({ storage: "sqlite" }),
        // One per User: Vault v1, Model Slots, Desk, push subscriptions.
        UserHub: exports.durableObject({ storage: "sqlite" }),
        // Stubs (501) so the class list is stable: Bridge relay (M3), Groups and Channels (Phase 2).
        DesktopRelay: exports.durableObject({ storage: "sqlite" }),
        GroupDO: exports.durableObject({ storage: "sqlite" }),
        ChannelDO: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        DB: bindings.d1(isProduction ? { name, ...(remoteId ? { id: remoteId } : {}) } : { name, id: LOCAL_D1_ID }),
        // cf provisions KV per Worker. Keep the original R2 binding on upgrades.
        KV: bindings.kv(),
        R2: legacy ? bindings.r2() : bindings.r2({ name: `${worker}-r2` }),
        ...(!isProduction && local("OWNER_SETUP") === "pending" && !legacy
          ? { BACKUPS: bindings.r2({ name: name + "-backups" }), INSTALLATION_ID: bindings.text(name) }
          : {}),
        BotAgent: bindings.durableObject({ worker, exportName: "BotAgent" }),
        UserHub: bindings.durableObject({ worker, exportName: "UserHub" }),
        DesktopRelay: bindings.durableObject({ worker, exportName: "DesktopRelay" }),
        GroupDO: bindings.durableObject({ worker, exportName: "GroupDO" }),
        ChannelDO: bindings.durableObject({ worker, exportName: "ChannelDO" }),
        // Without Vectorize each BotAgent uses its own SQLite index.
        ...(isProduction && vectorize === "on" ? { VECTORIZE: bindings.vectorize({ name: `${name}-memory` }) } : {}),

        RELEASE_VERSION: bindings.text(releaseVersion()),
        ENVIRONMENT: bindings.text(isProduction ? "production" : "development"),
        MODEL_BASE_URL: e2eVar(modelBaseUrl),
        // `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>`; empty = not used.
        AI_GATEWAY_URL: e2eVar(process.env.AI_GATEWAY_URL ?? ""),
        // Dev and E2E: empty = only the snapshot, so a test never needs the network.
        MODEL_CATALOG_URL: e2eVar(isProduction ? MODEL_CATALOG_URL.trim() : local("MODEL_CATALOG_URL")),
        ...(!isProduction && local("OWNER_SETUP") === "pending" ? { OWNER_SETUP: bindings.text("pending") } : {}),
        BETTER_AUTH_URL: bindings.text(isProduction ? publicUrl : ""),
        // Comma separated. Dev: override with TRUSTED_ORIGINS in the shell or `.dev.vars`.
        TRUSTED_ORIGINS: e2eVar(
          [
            ...(isProduction ? [publicUrl] : local("TRUSTED_ORIGINS", DEV_ORIGINS.join(",")).split(",")),
            ...NATIVE_ORIGINS,
          ]
            .map((o) => o.trim())
            .filter(Boolean)
            .join(","),
        ),
        // Public origin for links (Composio webhook URL). Empty = the request origin.
        PUBLIC_URL: e2eVar(isProduction ? publicUrl : local("PUBLIC_URL")),
        // Dev/E2E only: the echo Model (`duckbot-echo`, probes) and http://localhost for MCP,
        // Infisical, and the local fakes. Always off in production.
        ECHO_MODEL: bindings.text(isProduction ? "" : local("ECHO_MODEL", "on")),
        ALLOW_INSECURE_LOCALHOST: bindings.text(isProduction ? "" : local("ALLOW_INSECURE_LOCALHOST", "on")),
        // External API bases. Empty = the real service. Dev/E2E point them at local fakes.
        COMPOSIO_API_URL: e2eVar(isProduction ? "" : local("COMPOSIO_API_URL")),
        // Dev/E2E only: the MCP servers of the App catalog at one local fake.
        APP_MCP_BASE_URL: e2eVar(isProduction ? "" : local("APP_MCP_BASE_URL")),
        GITHUB_API_URL: e2eVar(isProduction ? "" : local("GITHUB_API_URL")),
        GITHUB_RAW_URL: e2eVar(isProduction ? "" : local("GITHUB_RAW_URL")),
        // Dev/E2E only: a fake OAuth provider (`fake`) for the Desktop sign-in test.
        DESKTOP_FAKE_OAUTH_URL: e2eVar(isProduction ? "" : local("DESKTOP_FAKE_OAUTH_URL")),
        // Computer (Instabox, BYOK). Empty = https://api.instabox.sh. Dev/E2E point it at the fake.
        SYNTHETIC_SCREEN: e2eVar(isProduction ? "" : local("SYNTHETIC_SCREEN")),
        INSTABOX_API_URL: e2eVar(isProduction ? "" : local("INSTABOX_API_URL")),
        TELEGRAM_API_URL: e2eVar(isProduction ? "" : local("TELEGRAM_API_URL")),

        // M8 Email Surface. Dev/E2E: domain `duckbot.test`, fake KV outbox, no real mail.
        EMAIL_DOMAIN: bindings.text(isProduction ? EMAIL_DOMAIN : local("EMAIL_DOMAIN", "duckbot.test")),
        EMAIL_PROVIDER: bindings.text(isProduction ? EMAIL_PROVIDER : local("EMAIL_PROVIDER", "fake")),
        EMAIL_REQUIRE_AUTH: bindings.text(isProduction ? "on" : local("EMAIL_REQUIRE_AUTH")),
        // Cloudflare Email Service send binding (production only, when Email is on).
        ...(isProduction && EMAIL_DOMAIN && EMAIL_PROVIDER === "cloudflare" ? { EMAIL: bindings.sendEmail() } : {}),

        // Email about the account (#218). A separate binding that can send only from this address. Bots cannot use it.
        ACCOUNT_EMAIL_FROM: e2eVar(isProduction ? ACCOUNT_EMAIL_FROM : local("ACCOUNT_EMAIL_FROM")),
        ACCOUNT_EMAIL_FAKE_URL: e2eVar(isProduction ? "" : local("ACCOUNT_EMAIL_FAKE_URL")),
        ...(isProduction && ACCOUNT_EMAIL_FROM
          ? { ACCOUNT_EMAIL: bindings.sendEmail({ allowedSenderAddresses: [ACCOUNT_EMAIL_FROM] }) }
          : {}),

        ADMIN_OWNER_ID: e2eVar(isProduction ? (process.env.ADMIN_OWNER_ID ?? "") : local("ADMIN_OWNER_ID")),
        DUCKBOT_CLI_RELEASED: bindings.text(
          isProduction ? (process.env.DUCKBOT_CLI_RELEASED ?? "off") : local("DUCKBOT_CLI_RELEASED", "on"),
        ),
        DISABLED_COMPUTER_CAPABILITIES: bindings.text(
          isProduction ? (process.env.DISABLED_COMPUTER_CAPABILITIES ?? "") : local("DISABLED_COMPUTER_CAPABILITIES"),
        ),

        // Only new requests use this switch. A saved decision stays in effect.
        ACCOUNT_DELETION: e2eVar(
          isProduction ? (process.env.ACCOUNT_DELETION ?? "on") : local("ACCOUNT_DELETION", "on"),
        ),
        E2E_SHORT_REMOVAL: e2eVar(mode === "e2e" ? local("E2E_SHORT_REMOVAL") : ""),

        // Secrets: `.dev.vars` locally (see `.dev.vars.example`), Secrets Store in production.
        // Required in production (dev falls back to dev-only keys).
        BETTER_AUTH_SECRET: bindings.secret(),
        VAULT_MASTER_KEY: bindings.secret(),
        ...(isProduction && legacy ? operatorPush(Boolean(remoteId)) : {}),
        ...(mode === "development" && local("FCM_DEV_PROJECT_ID")
          ? { FCM_DEV_PROJECT_ID: bindings.text(local("FCM_DEV_PROJECT_ID")), FCM_DEV_ACCESS_TOKEN: bindings.secret() }
          : {}),
        // Web Push (M2). Production only: without them Web Push is off (dev uses fixed dev-only keys).
        // VAPID_SUBJECT is a `mailto:` or `https:` contact for push services.
        ...(isProduction
          ? {
              VAPID_PUBLIC_KEY: bindings.secret(),
              VAPID_PRIVATE_KEY: bindings.secret(),
              VAPID_SUBJECT: bindings.secret(),
            }
          : {}),
        // Optional: the token of an AI Gateway that needs authentication. A declared Secret must exist at the deploy.
        ...(e2ePreview || (isProduction ? process.env.DUCKBOT_AI_GATEWAY_AUTH === "on" : local("AI_GATEWAY_TOKEN"))
          ? { AI_GATEWAY_TOKEN: bindings.secret() }
          : {}),
        // Optional: social sign-in, declare only the enabled providers.
        ...(providers.includes("google")
          ? { GOOGLE_CLIENT_ID: bindings.secret(), GOOGLE_CLIENT_SECRET: bindings.secret() }
          : {}),
        ...(providers.includes("github")
          ? { GITHUB_CLIENT_ID: bindings.secret(), GITHUB_CLIENT_SECRET: bindings.secret() }
          : {}),
      },
    },
  };
});
