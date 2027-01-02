const { randomBytes } = require("node:crypto");

const classes = ["BotAgent", "UserHub", "DesktopRelay", "GroupDO", "ChannelDO"];
// Published defaults, not entitlements. A list can cover only one page or jurisdiction.
const resources = [
  { path: "workers/scripts", permission: "Workers Scripts", free: 100, paid: 500 },
  { path: "d1/database", permission: "D1", free: 10, paid: 1000000 },
  { path: "storage/kv/namespaces", permission: "Workers KV Storage", free: 1000, paid: 1000 },
  { path: "r2/buckets", permission: "Workers R2 Storage", free: 1000000, paid: 1000000 },
  { path: "vectorize/v2/indexes", permission: "Vectorize", free: 100, paid: 50000 },
  {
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

async function checkAccount({ ask, write, request }) {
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

    const accounts = [];
    for (let page = 1; ; page++) {
      const body = await get("/accounts?page=" + page + "&per_page=50");
      if (!body || !body.result.length) {
        write("  Missing permission or account: Account Settings Read\n");
        return stop("Grant access to the target account.");
      }
      for (const account of body.result) accounts.push({ id: account.id, label: accountLabel(account, token) });
      if (!(body.result_info?.total_pages > page || body.result_info?.total_count > accounts.length)) break;
    }
    let target = accounts[0];
    if (accounts.length > 1) {
      accounts.forEach(({ label }, index) => write("  " + (index + 1) + ". " + label + "\n"));
      const choice = await ask("Choose an account number: ");
      if (!choice) return { output: unchanged };
      target = accounts[Number(choice) - 1];
      if (!/^[1-9]\d*$/.test(choice) || !target) return stop("Choose a listed account.");
    }

    const base = "/accounts/" + target.id + "/";
    const name = "duckbot-" + randomBytes(6).toString("hex");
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
    else write("  Address     https://" + worker + "." + subdomain + ".workers.dev\n");

    const full = [];
    write("\n  Read access and limits (visible count, Free / Paid defaults)\n");
    for (const resource of resources) {
      const body = await get(base + resource.path);
      if (!body) {
        missing.push(resource.permission + " Read");
        continue;
      }
      const items = resource.path === "r2/buckets" ? body.result.buckets : body.result;
      if (!Array.isArray(items)) throw new Error();
      const total = body.result_info?.total_count;
      const count = Number.isSafeInteger(total) && total >= items.length ? total : items.length;
      write(
        "  " + resource.permission + " Read: " + count + " visible, " + resource.free + " / " + resource.paid + "\n",
      );
      if (count + (resource.needed ?? 1) > resource.paid) full.push(resource.permission);
    }
    if (missing.length) {
      for (const permission of missing) write("  Missing permission: " + permission + "\n");
      return stop("Add the missing Read permissions to your token.");
    }
    if (full.length) return stop("Default limit reached for " + full.join(", ") + ". Check your plan.");

    write(`
  Write permissions and actual account limits are unverified.
  Check your plan before installation. Cloudflare selects placement.

  New resources in Cloudflare
  Worker ${worker} with one KV namespace (KV)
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
    return stop(error === expired ? authorization : error === limited ? limit : unavailable);
  }
}

module.exports = { checkAccount };
