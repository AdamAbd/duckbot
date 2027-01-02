const { randomBytes } = require("node:crypto");

const { resourceNames, installations, classes, checkAccountId, checkResources } = require("./installation.cjs");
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
  },
];
const unchanged = "  Nothing was changed.";
const authorization = "Authorization expired or invalid. Use a User API token that expires within 24 hours.";
const limit = "Cloudflare request limit reached. Wait before you try again.";
const unavailable = "Check your connection and Cloudflare account settings.";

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

async function checkAccount({
  ask,
  write,
  request,
  home,
  release,
  mode,
  socket,
  cancelled = new AbortController().signal,
}) {
  const store = installations(home);
  const stop = (message) => ({
    error: unchanged + "\n  " + message + "\n  Run npx duckbot " + (mode === "code" ? "code" : "deploy") + " again.",
  });
  let records;
  try {
    records = store.list();
  } catch {
    return stop("Check ~/.duckbot-installations for a pending write. Restore damaged records from backup.");
  }
  if ((mode === "--resume" || mode === "code") && !records.length)
    return stop("Restore the installation record from backup.");
  write(
    "\n  Create a User API token for the target account. Set expiry within 24 hours.\n" +
      "  https://dash.cloudflare.com/profile/api-tokens\n" +
      (mode === "code"
        ? "  Read Account Settings and Workers Scripts. Grant Edit for D1. Revoke the token on exit.\n"
        : "  Read Account Settings. Grant Edit for Workers Scripts, D1, Workers KV Storage,\n" +
          "  Workers R2 Storage and Vectorize. Revoke the token on exit.\n"),
  );
  let token = await ask("  Cloudflare User API token (hidden): ", true);
  if (!token) return { output: unchanged };

  // Never propagate a response body or transport error to the terminal.
  const expired = new Error();
  const limited = new Error();
  let access = cancelled;
  async function cloudflare(path, method = "GET", data) {
    access.throwIfAborted();
    const response = await request("https://api.cloudflare.com/client/v4" + path, {
      method,
      headers: { Authorization: "Bearer " + token, ...(data ? { "Content-Type": "application/json" } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
      redirect: "error",
      signal: AbortSignal.any([access, AbortSignal.timeout(15000)]),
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

  const get = (path) => cloudflare(path);
  try {
    const grant = await get("/user/tokens/verify");
    const remaining = Date.parse(grant?.result?.expires_on) - Date.now();
    if (grant?.result?.status !== "active" || !(remaining > 0 && remaining <= 86400000)) return stop(authorization);

    access = AbortSignal.any([cancelled, AbortSignal.timeout(remaining)]);
    const visible = await readList((page) => get("/accounts?page=" + page + "&per_page=50"));
    if (!visible?.length) {
      write("  Missing permission or account: Account Settings Read\n");
      return stop("Grant access to the target account.");
    }
    const accounts = visible.map((account) => ({ id: account.id, label: accountLabel(account, token) }));
    let target = accounts[0];
    if (accounts.length > 1) {
      accounts.forEach(({ label }, index) => write("  " + (index + 1) + ". " + label + "\n"));
      const choice = await ask("Choose an account number: ", false, access);
      if (!choice) return { output: unchanged };
      target = accounts[Number(choice) - 1];
      if (!/^[1-9]\d*$/.test(choice) || !target) return stop("Choose a listed account.");
    }

    const base = "/accounts/" + target.id + "/";
    let record = mode === "--new" ? undefined : records[0];
    if (mode !== "--new" && records.length > 1) {
      records.forEach(({ installationId, accountId }, index) =>
        write("  " + (index + 1) + ". " + installationId + " (" + accountId + ")\n"),
      );
      const choice = await ask("Choose an installation number: ", false, access);
      if (!choice) return { output: unchanged };
      record = records[Number(choice) - 1];
      if (!/^[1-9]\d*$/.test(choice) || !record) return stop("Choose a listed installation.");
    }
    const conflict = checkAccountId(record, target);
    if (conflict) return stop(conflict.replaceAll(token, "[hidden]"));

    const domain = await get(base + "workers/subdomain");
    const subdomain = domain?.result?.subdomain;
    if (
      (domain || mode === "code") &&
      (typeof subdomain !== "string" ||
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain) ||
        subdomain.includes(token))
    )
      return stop("Check the workers.dev subdomain for this account.");

    if (mode === "code") {
      if (!record?.completedSteps.includes("installed") || !record.resourceIds.worker || !record.resourceIds.database)
        return stop("Finish the installation first.");
      const worker = resourceNames(record).worker;
      const settings = await get(base + "workers/scripts/" + worker + "/settings");
      const bindings = settings?.result?.bindings ?? [];
      if (
        !bindings.some((b) => b.name === "DB" && b.type === "d1" && b.database_id === record.resourceIds.database) ||
        !bindings.some((b) => b.name === "OWNER_SETUP" && b.text === "pending")
      )
        return stop("Check the server and database in the installation record.");
      const origin = "https://" + worker + "." + subdomain + ".workers.dev";
      if (!bindings.some((b) => b.name === "BETTER_AUTH_URL" && b.text === origin))
        return stop("Check the server address in Cloudflare.");
      const answer = await ask("Replace the code for " + worker + "? (y/N) ", false, access);
      if (!/^y$/i.test(answer ?? "")) return { output: unchanged };
      const locked = store.claim(record);
      try {
        const api = async (path, method, data) => (await cloudflare(base + path, method, data))?.result;
        const code = await require("./database.cjs").database(api, record.resourceIds.database).setupCode(true);
        return { output: "  Open      " + origin + "/setup\n  Code      " + code + "   (works once, for 15 minutes)" };
      } catch {
        return { error: "Could not confirm the new code. Check D1 access and run npx duckbot code again." };
      } finally {
        store.release(locked);
      }
    }
    if (record && release && record.releaseDigest !== release.digest)
      return stop("Use the original signed release for this installation.");
    if (record && release && record.completedSteps.includes("installed"))
      return stop("Already installed. Use --new for a second server.");
    if (record && release && mode !== "--resume")
      return stop("Run npx duckbot deploy --resume to continue or use --new for a second server.");
    const name = record?.installationId ?? "duckbot-" + randomBytes(6).toString("hex");
    const worker = name + "-web";
    write("\n  Account     " + target.label + " (Cloudflare)\n");
    const missing = [];
    if (!domain) missing.push("Workers Scripts Read (workers.dev)");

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
    }
    if (missing.length) {
      for (const permission of missing) write("  Missing permission: " + permission + "\n");
      return stop("Add the missing Read permissions to your token.");
    }

    const pending = {};
    const mismatch = checkResources(record, name, inventory, pending, mode === "--new" && records.length > 0);
    const names = resourceNames(record, name);
    if (mismatch) return stop(mismatch.replaceAll(token, "[hidden]"));
    const present = { ...record?.resourceIds, ...pending };
    for (const resource of resources) {
      const needed =
        resource.key === "namespaces" ? classes : resource.key === "bucket" ? ["bucket", "backups"] : [resource.key];
      const additions = needed.filter((key) => !present[key]).length;
      if (inventory[resource.key].length + additions > resource.paid) full.push(resource.permission);
    }
    if (!record) write("  No local record. For an existing server, restore its record from backup.\n");
    write("  Address     https://" + worker + "." + subdomain + ".workers.dev\n");
    write(limits.join(""));
    if (full.length) return stop("Default limit reached for " + full.join(", ") + ". Check your plan.");
    write(`
  Write permissions and actual account limits are unverified.
  Check your plan before installation. Cloudflare selects placement.

  ${record ? "Installation resources" : "New resources"} in Cloudflare
  Worker ${worker} with one KV namespace (${names.kv})
  D1 database ${names.database}
  R2 file bucket ${names.bucket}
  R2 backup bucket ${names.backups}
  Vectorize index ${names.index}
  Each new store gets a random suffix for recovery.
  Durable Object classes: ${classes.join(", ")}

  Cloudflare stores chats, Memory and files. Only Cloudflare receives this check.
  When enabled, Model vendors receive requests, Composio receives App data,
  Instabox receives Computer tasks and Infisical receives Secrets.
  Enable R2 first. Usage above free limits can cost money.
  The installer never upgrades your plan. Check Workers and Vectorize limits.
  Cloudflare may charge you: https://dash.cloudflare.com/billing

`);
    const answer = await ask("? Install to this account? (y/N) ", false, access);
    if (access.aborted || Date.parse(grant.result.expires_on) <= Date.now()) return stop(authorization);
    if (!/^y$/i.test(answer ?? "")) return { output: unchanged };
    if (!release) return stop("Check the signed release.");
    return await require("./install.cjs").install({
      store,
      record,
      pending,
      release,
      write,
      request,
      socket,
      readList,
      name,
      accountId: target.id,
      origin: "https://" + worker + "." + subdomain + ".workers.dev",
      token: () => token,
      cancelled,
      access,
      expires: Date.parse(grant.result.expires_on),
    });
  } catch (error) {
    if (error === incomplete)
      return stop("The check is incomplete. Check the account and resource lists in Cloudflare.");
    return stop(error === expired ? authorization : error === limited ? limit : unavailable);
  } finally {
    token = "";
    write("  Revoke the User API token in Cloudflare. The installer cannot revoke it.\n");
  }
}

module.exports = { checkAccount };
