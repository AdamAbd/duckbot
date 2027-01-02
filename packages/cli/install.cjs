const { classes, resourceNames } = require("./installation.cjs");
const { database } = require("./database.cjs");
const { workerConfig, bindings, keys, secretNames, upload } = require("./worker.cjs");
const { qr } = require("./qr.cjs");

const steps = ["Database", "Stores and file bucket", "Search index", "Keys", "Server", "Address and HTTPS", "Check"];

function upgrade(url, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    function finish(ok) {
      signal.removeEventListener("abort", cancel);
      socket.close();
      if (ok) resolve();
      else reject(new Error());
    }
    function cancel() {
      finish(false);
    }
    signal.addEventListener("abort", cancel, { once: true });
    socket.onopen = () => finish(true);
    socket.onerror = cancel;
  });
}

async function check(api, script, expected, index, origin, version, send, socket, signal) {
  const settings = await api(script + "/settings");
  for (const binding of expected) {
    const actual = settings.bindings.find((item) => item.name === binding.name);
    if (!actual || Object.keys(binding).some((key) => binding[key] !== actual[key])) throw new Error();
  }
  const { config } = await api("vectorize/v2/indexes/" + index);
  if (config.dimensions !== 384 || config.metric !== "cosine") throw new Error();
  const url = origin + "/api/health";
  const response = await send(url, { method: "GET" });
  const status = await response.json();
  if (
    !response.ok ||
    !status.ok ||
    status.version !== version ||
    status.bindings !== "ready" ||
    status.migrations !== "current" ||
    status.push !== "on"
  )
    throw new Error();
  for (const [callback, code] of [
    [origin + "/api/auth/callback/google", 204],
    [origin + "/api/auth/callback/github", 204],
    ["https://wrong.invalid/", 403],
  ]) {
    const reply = await send(url, { method: "GET", headers: { "Duckbot-Callback": callback } });
    if (reply.status !== code) throw new Error();
  }
  await socket(url.replace("https:", "wss:"), signal);
}

async function install({
  store,
  record,
  pending,
  release,
  write,
  request,
  socket = upgrade,
  readList,
  name,
  accountId,
  origin,
  token,
  expires,
  cancelled,
  access,
}) {
  let step = 0,
    claimed = false;
  let signal = access;
  function progress(number) {
    step = number - 1;
    draw(step);
  }
  function draw(current) {
    const lines = steps.map((label, index) => {
      const mark = index < current ? "✓" : index === current ? "→" : " ";
      return "  " + mark + " " + (index + 1) + "/7  " + label + (index === current ? "…" : "");
    });
    write((current > 0 ? "\x1b[7A\x1b[J" : "") + lines.join("\n") + "\n");
  }
  async function send(url, init, timeout = 15000) {
    signal.throwIfAborted();
    if (Date.now() >= expires) throw new Error();
    return request(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });
  }
  const base = "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/";
  async function call(path, method = "GET", data, credential = token()) {
    const headers = { Authorization: "Bearer " + credential };
    let body = data;
    if (data && !(data instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(data);
    }
    if (method === "PUT" && data instanceof FormData) headers["If-None-Match"] = "*";
    const response = await send(base + path, { method, headers, body }, data instanceof FormData ? 120000 : 15000);
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.success !== true) throw new Error();
    return result;
  }
  async function api(...args) {
    return (await call(...args)).result;
  }
  function complete(key, value) {
    record = store.complete(record, key, value);
  }
  async function create(key, path, field, id, extra = {}) {
    if (record.resourceIds[key]) return;
    record = store.begin(record, key);
    const target = resourceNames(record)[key];
    if (pending[key]) return complete(key, pending[key]);
    const row = await api(path, "POST", { [field]: target, ...extra });
    if (row[field] !== target) throw new Error();
    complete(key, row[id]);
  }

  try {
    write("\n  Installing to " + new URL(origin).host + "\n\n");
    progress(1);
    const config = workerConfig(release);
    record ??= store.create({ accountId, installationId: name, releaseDigest: release.digest });
    record = store.claim(record);
    claimed = true;
    await create("database", "d1/database", "name", "uuid");
    const db = database(api, record.resourceIds.database);
    if (!record.completedSteps.includes("migrations")) complete("migrations", await db.migrate(release.files, send));

    progress(2);
    await create("kv", "storage/kv/namespaces", "title", "id");
    await create("bucket", "r2/buckets", "name", "creation_date");
    await create("backups", "r2/buckets", "name", "creation_date");
    progress(3);
    await create("index", "vectorize/v2/indexes", "name", "created_on", {
      config: { dimensions: 384, metric: "cosine" },
    });

    progress(4);
    const names = resourceNames(record);
    const script = "workers/scripts/" + names.worker;
    if (pending.worker) complete("worker", pending.worker);
    record = store.begin(record, "worker");
    const expected = bindings(config, record, origin);
    // The first script PUT commits all five Secrets together. Never PUT an existing script.
    if (!record.resourceIds.worker) {
      // Even if the list is stale, never upload over a script with Secrets.
      const probe = await send(base + script + "/secrets", {
        method: "GET",
        headers: { Authorization: "Bearer " + token() },
      });
      if (probe.status !== 404) throw new Error();
    }
    const values = record.resourceIds.worker ? null : keys(origin);
    progress(5);
    if (values) {
      const created = await upload(api, script, record, release, config, expected, values);
      complete("worker", created.tag);
    }
    const secrets = await api(script + "/secrets");
    if (secretNames.some((name) => !secrets.some((secret) => secret.name === name))) throw new Error();
    const namespaces = await readList((page) =>
      call("workers/durable_objects/namespaces" + (page === 1 ? "" : "?page=" + page)),
    );
    for (const key of classes) {
      const matches = namespaces.filter((row) => row.script === names.worker && row.class === key);
      if (matches.length !== 1) throw new Error();
      if (!record.resourceIds[key]) complete(key, matches[0].id);
      else if (record.resourceIds[key] !== matches[0].id) throw new Error();
    }
    progress(6);
    if (!record.completedSteps.includes("address")) {
      await api(script + "/schedules", "PUT", [{ cron: "17 * * * *" }]);
      await api(script + "/subdomain", "POST", { enabled: true, previews_enabled: false });
      complete("address");
    }
    progress(7);
    signal = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
    await check(api, script, expected, names.index, origin, release.version, send, socket, signal);
    const picture = qr(origin);
    const code = await db.setupCode();
    signal.throwIfAborted();
    complete("installed");
    draw(7);
    return {
      output:
        "\n  ✓ Duck Bot runs on your account\n\n  Open      " +
        origin +
        "/setup\n  Code      " +
        code +
        "   (works once, for 15 minutes)\n\n" +
        picture,
    };
  } catch {
    const reason = cancelled.aborted ? "interrupted" : "failed";
    const advice =
      step === 6
        ? "Check bindings and the address. DNS and HTTPS can take a few minutes."
        : "Check your permissions, plan and connection.";
    return {
      error:
        "  ✗ " +
        (step + 1) +
        "/7  " +
        steps[step] +
        " " +
        reason +
        ".\n  Your keys and data are safe. No resources were deleted.\n  " +
        advice +
        "\n\n  Go on from step " +
        (step + 1) +
        "\n  $ npx duckbot deploy" +
        (record ? " --resume" : ""),
    };
  } finally {
    if (claimed) {
      try {
        store.release(record);
      } catch {
        write("  Check the installation record before continuing.\n");
      }
    }
  }
}
module.exports = { install };
