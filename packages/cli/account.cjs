const { randomBytes } = require("node:crypto");

const { installations, classes, checkAccountId, checkResources } = require("./installation.cjs");
// Published defaults, not entitlements. A list can cover only one page or jurisdiction.
const resources = [
  { key: "worker", path: "workers/scripts", permission: "Workers Scripts", free: 100, paid: 500 },
  { key: "database", path: "d1/database", permission: "D1", free: 10, paid: 1000000 },
  { key: "kv", path: "storage/kv/namespaces", permission: "Workers KV Storage", free: 1000, paid: 1000 },
  { key: "bucket", path: "r2/buckets", permission: "Workers R2 Storage", free: 1000000, paid: 1000000 },
  { key: "index", path: "vectorize/v2/indexes", permission: "Vectorize", free: 100, paid: 50000 },
  {
    key: "namespaces",
    path: "workers/durable_objects/namespaces",
    permission: "Workers Scripts (Durable Objects)",
    free: 100,
    paid: 500,
    needed: classes.length,
  },
];
const unchanged = "  Nothing was changed.";
const authorization = "Authorization expired or invalid. Use a User API token that expires within 24 hours.";
const limit = "Cloudflare request limit reached. Wait before you try again.";
const unavailable = "Check your connection and Cloudflare account settings.";

function stop(message) {
  return { error: unchanged + "\n  " + message + "\n  Run npx duckbot deploy again." };
}

function accountLabel(account, token) {
  if (
    typeof account.id !== "string" ||
    !/^[a-f0-9]{32}$/.test(account.id) ||
    account.id.includes(token) ||
    typeof account.name !== "string"
  )
    throw new Error();
  const name = account.name
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")
    .trim()
    .replaceAll(token, "[hidden]");
  return name.slice(0, 100) + " (" + account.id + ")";
}

const incomplete = new Error();
async function readList(requestPage, buckets = false) {
  const rows = [];
  const seen = new Set();
  let pages = 1;
  let total;
  for (let page = 1; page <= pages; page++) {
    const body = await requestPage(page);
    if (!body) return null;
    const items = buckets ? body.result?.buckets : body.result;
    const info = body.result_info ?? {};
    if (
      !Array.isArray(items) ||
      info.cursor ||
      info.cursors?.after ||
      info.has_more ||
      body.result?.cursor ||
      (info.page !== undefined && info.page !== page)
    )
      throw incomplete;
    if (info.total_pages !== undefined) {
      if (
        !Number.isSafeInteger(info.total_pages) ||
        info.total_pages < 0 ||
        (info.total_pages === 0 && items.length > 0) ||
        info.total_pages > 1000 ||
        (page > 1 && info.total_pages !== pages)
      )
        throw incomplete;
      pages = info.total_pages;
    }
    if (info.total_count !== undefined) {
      if (!Number.isSafeInteger(info.total_count) || (total !== undefined && total !== info.total_count))
        throw incomplete;
      total = info.total_count;
      // Some lists give a total and a page size, but no number of pages.
      if (info.total_pages === undefined && info.per_page > 0) pages = Math.ceil(total / info.per_page);
      if (pages > 1000) throw incomplete;
    }
    if (
      (!items.length && (page > 1 || pages > 1)) ||
      (total === undefined && info.total_pages === undefined && items.length >= info.per_page)
    )
      throw incomplete;
    for (const item of items) {
      const identity = item?.id ?? item?.uuid ?? item?.name;
      if (typeof identity !== "string" || seen.has(identity)) throw incomplete;
      seen.add(identity);
      rows.push(item);
    }
  }
  if (total !== undefined && rows.length !== total) throw incomplete;
  return rows;
}

async function checkAccount({ ask, write, request, home }) {
  let records;
  try {
    records = installations(home).list();
  } catch {
    return stop("Check ~/.duckbot-installations for a pending write. Restore damaged records from backup.");
  }
  write(
    "\n  Create a User API token for the target account. Set expiry within 24 hours.\n" +
      "  https://dash.cloudflare.com/profile/api-tokens\n" +
      "  Read only: Account Settings, Workers Scripts, D1, Workers KV Storage,\n" +
      "  Workers R2 Storage and Vectorize. Revoke the token after the check.\n",
  );
  const token = await ask("  Cloudflare User API token (hidden): ", true);
  if (!token) return { output: unchanged };

  // Never propagate a response body or transport error to the terminal.
  const expired = new Error();
  const limited = new Error();
  async function get(path) {
    const response = await request("https://api.cloudflare.com/client/v4" + path, {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    // Cloudflare answers 400 to a token with an incorrect format, for example after an incomplete paste.
    if (response.status === 401 || (response.status === 400 && path === "/user/tokens/verify")) throw expired;
    if (response.status === 429) throw limited;
    if (response.status === 403) return null;
    if (!response.ok) throw new Error();
    const body = await response.json();
    if (body.success !== true) throw new Error();
    return body;
  }

  try {
    const grant = await get("/user/tokens/verify");
    const remaining = Date.parse(grant?.result?.expires_on) - Date.now();
    if (grant?.result?.status !== "active" || !(remaining > 0 && remaining <= 86400000)) return stop(authorization);

    const visible = await readList((page) => get("/accounts?page=" + page + "&per_page=50"));
    if (!visible?.length) {
      write("  Missing permission or account: Account Settings Read\n");
      return stop("Grant access to the target account.");
    }
    const accounts = visible.map((account) => ({ id: account.id, label: accountLabel(account, token) }));
    let target = accounts[0];
    if (accounts.length > 1) {
      accounts.forEach(({ label }, index) => write("  " + (index + 1) + ". " + label + "\n"));
      const choice = await ask("Choose an account number: ");
      if (!choice) return { output: unchanged };
      target = accounts[Number(choice) - 1];
      if (!/^[1-9]\d*$/.test(choice) || !target) return stop("Choose a listed account.");
    }

    const base = "/accounts/" + target.id + "/";
    let record = records[0];
    if (records.length > 1) {
      records.forEach(({ installationId, accountId }, index) =>
        write("  " + (index + 1) + ". " + installationId + " (" + accountId + ")\n"),
      );
      const choice = await ask("Choose an installation number: ");
      if (!choice) return { output: unchanged };
      record = records[Number(choice) - 1];
      if (!/^[1-9]\d*$/.test(choice) || !record) return stop("Choose a listed installation.");
    }
    const conflict = checkAccountId(record, target);
    if (conflict) return stop(conflict.replaceAll(token, "[hidden]"));

    const name = record?.installationId ?? "duckbot-" + randomBytes(6).toString("hex");
    const worker = name + "-web";
    write("\n  Account     " + target.label + " (Cloudflare)\n");
    const domain = await get(base + "workers/subdomain");
    const subdomain = domain?.result?.subdomain;
    const missing = [];
    if (!domain) missing.push("Workers Scripts Read (workers.dev)");
    else if (
      typeof subdomain !== "string" ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain) ||
      subdomain.includes(token)
    )
      return stop("Check the workers.dev subdomain for this account.");

    const full = [];
    const inventory = {};
    const limits = ["\n  Read access and limits (visible count, Free / Paid defaults)\n"];
    for (const resource of resources) {
      const items = await readList(
        (page) => get(base + resource.path + (page === 1 ? "" : "?page=" + page)),
        resource.key === "bucket",
      );
      if (!items) {
        missing.push(resource.permission + " Read");
        continue;
      }
      inventory[resource.key] = items;
      const count = items.length;
      limits.push(
        "  " + resource.permission + " Read: " + count + " visible, " + resource.free + " / " + resource.paid + "\n",
      );
      const saved =
        resource.key === "namespaces"
          ? classes.filter((key) => record?.resourceIds[key]).length
          : Number(Boolean(record?.resourceIds[resource.key]));
      if (count + (resource.needed ?? 1) - saved > resource.paid) full.push(resource.permission);
    }
    if (missing.length) {
      for (const permission of missing) write("  Missing permission: " + permission + "\n");
      return stop("Add the missing Read permissions to your token.");
    }

    const mismatch = checkResources(record, name, inventory);
    if (mismatch) return stop(mismatch.replaceAll(token, "[hidden]"));
    if (!record) write("  No local record. For an existing server, restore its record from backup.\n");
    write("  Address     https://" + worker + "." + subdomain + ".workers.dev\n");
    write(limits.join(""));
    if (full.length) return stop("Default limit reached for " + full.join(", ") + ". Check your plan.");
    write(`
  Write permissions and actual account limits are unverified.
  Check your plan before installation. Cloudflare selects placement.

  ${record ? "Installation resources" : "New resources"} in Cloudflare
  Worker ${worker} with one KV namespace (${worker}-kv)
  D1 database ${name}
  R2 file bucket ${worker}-r2
  Vectorize index ${name}-memory
  Durable Object classes: ${classes.join(", ")}

  Cloudflare stores chats, Memory and files. Only Cloudflare receives this check.
  When enabled, Model vendors receive requests, Composio receives App data,
  Instabox receives Computer tasks and Infisical receives Secrets.
  Cloudflare may charge you: https://dash.cloudflare.com/billing

`);
    const answer = await ask("? Install to this account? (y/N) ");
    return /^y(es)?$/i.test(answer ?? "")
      ? { error: "  Installation is not available yet.\n" + unchanged }
      : { output: unchanged };
  } catch (error) {
    if (error === incomplete)
      return stop("The check is incomplete. Check the account and resource lists in Cloudflare.");
    return stop(error === expired ? authorization : error === limited ? limit : unavailable);
  }
}

module.exports = { checkAccount };
