import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vite-plus/test";
import { migrateDurableObject } from "@duckbot/db";
import * as bot from "@duckbot/db/bot-agent";
import * as hub from "@duckbot/db/user-hub";
import * as group from "@duckbot/db/group";
import * as channel from "@duckbot/db/channel";
import { DURABLE_OBJECTS, KV_KEYS, R2_FOLDERS } from "../../../../../packages/harness/src/account/account-inventory";
import { fakeDoStorage, tableNames } from "../../../../../packages/harness/src/testing/do-sqlite";
import { testD1 } from "../test-d1";
import { omitted, tables } from "./service";

it("requires an explicit backup decision for every store and table", () => {
  const root = resolve(import.meta.dirname, "../../../../..");
  const source = (file: string) => readFileSync(resolve(root, file), "utf8");
  const sorted = (names: string) => names.split(" ").sort();
  const classes = sorted("UserHub BotAgent GroupDO ChannelDO DesktopRelay");
  expect(Object.keys(DURABLE_OBJECTS).sort()).toEqual(classes);
  const config = source("apps/web/cloudflare.config.ts");
  expect([...config.matchAll(/(\w+): bindings.durableObject\(/g)].map((m) => m[1]!).sort()).toEqual(classes);
  expect(
    [...source("packages/cli/worker.cjs").matchAll(/name: "(\w+)", type: "r2_bucket"/g)].map((m) => m[1]!),
  ).toEqual(["R2", "BACKUPS"]);
  expect(Object.keys(KV_KEYS).sort()).toEqual(
    sorted("composio-hook computer-agents skill-check ws-ticket desktop-code model-catalog vendor-policy email"),
  );
  expect(Object.keys(R2_FOLDERS).sort()).toEqual(sorted("attachments archive reports skills pictures exports"));
  expect(tableNames(testD1().d1)).toEqual([...tables, ...omitted].sort());
  for (const [schema, names] of [
    [
      bot,
      "chat_position activity_log app_tool_classes approvals coding_permissions coding_run_output coding_runs delegated_approvals delegations long_term_memory memory_changelog memory_vectors messages messages_fts messages_fts_config messages_fts_content messages_fts_data messages_fts_dirty messages_fts_docsize messages_fts_idx messages_fts_state missed_runs pictures profile_entries profile_proposals reactions reported_items routines runs settings surface_runs tasks threads triggers turn_chunks turns usage_daily work_steps",
    ],
    [
      hub,
      "account_deletion app_accounts apps bot_deletions coding_agent_usage custom_providers data_download_entries data_download_parts data_downloads desk_items external_secrets mcp_servers mcp_sign_ins push_subscriptions secret_requests secrets settings shared_memories shared_profile skill_reviews vendors",
    ],
    [group, "chat_position group_messages group_queue group_reactions group_state group_work"],
    [channel, "chat_position channel_posts channel_reactions channel_state channel_threads channel_work"],
  ] as const) {
    const storage = fakeDoStorage();
    migrateDurableObject(storage, schema.migrations);
    expect(tableNames(storage.db)).toEqual(sorted("__duckbot_migrations " + names));
  }
  const relay = [
    ...source("packages/harness/src/relay/relay-core.ts").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g),
  ].map((m) => m[1]!);
  expect(relay.sort()).toEqual(
    sorted(
      "bots devices folder_requests folder_support pairing_tries removed_folders request_support run_agents run_folders runs",
    ),
  );
});

it("requires a decision for a new object key, bucket or asynchronous store", () => {
  const root = resolve(import.meta.dirname, "../../../../..");
  const config = readFileSync(resolve(root, "apps/web/cloudflare.config.ts"), "utf8");
  expect(
    [...config.matchAll(/(\w+):\s*(?:legacy\s*\?\s*)?bindings\.(?:r2|queue|workflow|kv|vectorize|d1)\(/g)].map(
      (m) => m[1]!,
    ),
  ).toEqual(["DB", "KV", "R2", "BACKUPS", "VECTORIZE"]);
  const sources = resolve(root, "packages/harness/src");
  const writers = new Set<string>();
  for (const path of readdirSync(sources, { recursive: true, encoding: "utf8" })) {
    if (!path.endsWith(".ts") || path.endsWith(".test.ts") || path.startsWith("testing/")) continue;
    const source = readFileSync(resolve(sources, path), "utf8");
    for (const match of source.matchAll(/\b(?:kv|storage|KV)\.put\(([^,]+)/g)) writers.add(path + " " + match[1]);
  }
  expect([...writers].sort()).toEqual(
    [
      "account/backup.ts key",
      "background-retry.ts this.key",
      'bot/bot-agent.ts "copySource"',
      'bot/bot-agent.ts "live-run:" + runId',
      "bot/bot-agent.ts ACCOUNT_KEPT_KEY",
      "bot/bot-agent.ts ACCOUNT_STOPPED_KEY",
      "bot/bot-agent.ts ANSWER_ALARM_KEY",
      "bot/bot-agent.ts DELETION_KEY",
      "bot/bot-agent.ts EXPIRY_REPAIRED_KEY",
      "bot/bot-agent.ts key",
      "computer/computer-service.ts this.agentsKey()",
      'hub/user-hub.ts "email:resend"',
      'hub/user-hub.ts "screen"',
      'hub/user-hub.ts "telegram:connection"',
      "hub/user-hub.ts `composio-hook:${hookId}`",
      'relay/desktop-relay.ts "folder:" + id',
      'relay/desktop-relay.ts "userId"',
      "surfaces/conversation.ts READ_KEY",
      "surfaces/conversation.ts SYNCED_KEY",
      "surfaces/email/sender.ts DAILY_LIMIT_KEY",
      "surfaces/email/sender.ts FAKE_OUTBOX_KEY",
      "turn/remote-catalog.ts MODEL_CATALOG_CHECK_KEY",
      "turn/remote-catalog.ts MODEL_CATALOG_KEY",
    ].sort(),
  );
});
