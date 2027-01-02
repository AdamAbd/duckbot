import { readFileSync } from "node:fs";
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
  expect([...config.matchAll(/(\w+): bindings.durableObject\(/g)].map((m) => m[1]).sort()).toEqual(classes);
  expect([...source("packages/cli/worker.cjs").matchAll(/name: "(\w+)", type: "r2_bucket"/g)].map((m) => m[1])).toEqual(
    ["R2", "BACKUPS"],
  );
  expect(Object.keys(KV_KEYS).sort()).toEqual(
    sorted("composio-hook computer-agents skill-check ws-ticket desktop-code model-catalog vendor-policy email"),
  );
  expect(Object.keys(R2_FOLDERS).sort()).toEqual(sorted("attachments archive reports skills pictures exports"));
  expect(tableNames(testD1().d1)).toEqual([...tables, ...omitted].sort());
  for (const [schema, names] of [
    [
      bot,
      "activity_log app_tool_classes approvals coding_permissions coding_run_output coding_runs delegated_approvals delegations long_term_memory memory_changelog memory_vectors messages missed_runs pictures profile_entries profile_proposals reactions reported_items routines runs settings surface_runs tasks threads triggers turn_chunks turns usage_daily work_steps",
    ],
    [
      hub,
      "account_deletion app_accounts apps bot_deletions coding_agent_usage custom_providers data_download_entries data_download_parts data_downloads desk_items external_secrets mcp_servers mcp_sign_ins push_subscriptions secret_requests secrets settings shared_memories shared_profile skill_reviews vendors",
    ],
    [group, "group_messages group_queue group_reactions group_state group_work"],
    [channel, "channel_posts channel_reactions channel_state channel_threads channel_work"],
  ] as const) {
    const storage = fakeDoStorage();
    migrateDurableObject(storage, schema.migrations);
    expect(tableNames(storage.db)).toEqual(sorted("__duckbot_migrations " + names));
  }
  const relay = [
    ...source("packages/harness/src/relay/relay-core.ts").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g),
  ].map((m) => m[1]);
  expect(relay.sort()).toEqual(
    sorted(
      "bots devices folder_requests folder_support pairing_tries removed_folders request_support run_agents run_folders runs",
    ),
  );
});
