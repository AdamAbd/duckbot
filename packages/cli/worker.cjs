const { randomBytes, createECDH } = require("node:crypto");
const { extname } = require("node:path");
const { classes, resourceNames } = require("./installation.cjs");
const { digest } = require("./release.cjs");

const root = "apps/web/.cloudflare/output/v1/workers/default/";
const secretNames = [
  "BETTER_AUTH_SECRET",
  "VAULT_MASTER_KEY",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
];
function keys(origin) {
  const pair = createECDH("prime256v1");
  const publicKey = pair.generateKeys();
  const scalar = pair.getPrivateKey();
  const privateKey = Buffer.alloc(32);
  scalar.copy(privateKey, 32 - scalar.length);
  return [
    randomBytes(32).toString("base64url"),
    randomBytes(32).toString("base64"),
    publicKey.toString("base64url"),
    privateKey.toString("base64url"),
    origin,
  ];
}

function bindings(config, record, origin) {
  const names = resourceNames(record);
  const values = {};
  for (const [key, binding] of Object.entries(config.env)) {
    if (binding.type === "text") values[key] = binding.value;
  }
  Object.assign(values, {
    PUBLIC_URL: origin,
    BETTER_AUTH_URL: origin,
    TRUSTED_ORIGINS: origin + ",tauri://localhost,duckbot://",
    OWNER_SETUP: "pending",
    INSTALLATION_ID: record.installationId,
  });
  return [
    { name: "DB", type: "d1", database_id: record.resourceIds.database },
    { name: "KV", type: "kv_namespace", namespace_id: record.resourceIds.kv },
    { name: "R2", type: "r2_bucket", bucket_name: names.bucket },
    { name: "BACKUPS", type: "r2_bucket", bucket_name: names.backups },
    { name: "VECTORIZE", type: "vectorize", index_name: names.index },
    ...classes.map((name) => ({ name, type: "durable_object_namespace", class_name: name })),
    ...Object.entries(values).map(([name, text]) => ({ type: "plain_text", name, text })),
    ...secretNames.map((name) => ({ name, type: "secret_text" })),
  ];
}

const mime = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".txt": "text/plain",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".avif": "image/avif",
};
async function assets(api, script, files) {
  const manifest = {},
    parts = new Map();
  for (const [path, data] of files) {
    if (!path.startsWith(root + "assets/")) continue;
    const type = mime[extname(path)] ?? "application/octet-stream";
    const hash = digest(Buffer.concat([Buffer.from(type + "\0"), data])).slice(0, 32);
    manifest[path.slice(root.length + 6)] = { hash, size: data.length };
    parts.set(hash, { type, data });
  }
  const session = await api(script + "/assets-upload-session", "POST", { manifest });
  let jwt = session.jwt;
  if (!jwt) throw new Error();
  for (const bucket of session.buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const { type, data } = parts.get(hash);
      form.append(hash, new Blob([data.toString("base64")], { type }), hash);
    }
    const result = await api("workers/assets/upload?base64=true", "POST", form, session.jwt);
    jwt = result.jwt;
  }
  if (!jwt) throw new Error();
  return jwt;
}
async function upload(api, script, record, release, config, expected, values) {
  const jwt = await assets(api, script, release.files);
  const form = new FormData();
  for (const [path, data] of release.files) {
    if (!path.startsWith(root + "bundle/") || path.endsWith(".map")) continue;
    const name = path.slice(root.length + 7);
    const type = /\.m?js$/.test(name) ? "application/javascript+module" : mime[extname(name)];
    if (!type) throw new Error();
    form.append(name, new Blob([data], { type }), name);
  }
  if (!form.has(config.manifest.mainModule)) throw new Error();
  const metadata = {
    main_module: config.manifest.mainModule,
    compatibility_date: config.compatibilityDate,
    compatibility_flags: config.compatibilityFlags,
    assets: { jwt, config: { run_worker_first: false } },
    tags: ["install-" + record.intents.worker],
    migrations: { new_tag: "v1", new_sqlite_classes: classes },
    bindings: expected.map((binding) =>
      binding.type === "secret_text" ? { ...binding, text: values[secretNames.indexOf(binding.name)] } : binding,
    ),
  };
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  return api(script, "PUT", form);
}

function workerConfig(release) {
  const config = JSON.parse(release.files.get(root + "worker.config.json").toString());
  if (
    config.env.RELEASE_VERSION.value !== release.version ||
    config.env.ENVIRONMENT.value !== "production" ||
    !release.files.has(root + "bundle/" + config.manifest.mainModule)
  )
    throw new Error();
  return config;
}
module.exports = { bindings, keys, secretNames, upload, workerConfig };
