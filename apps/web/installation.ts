import { join } from "node:path";

/** All tools must select the same installation before they resolve bindings or apply migrations. */
export function installation() {
  const name = process.env.DUCKBOT_INSTALLATION ?? "duckbot";
  if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(name)) {
    throw new Error(
      "DUCKBOT_INSTALLATION must be 3 to 32 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit.",
    );
  }
  const legacy = name === "duckbot";
  const worker = `${name}-web`;
  const idKey = legacy ? "DUCKBOT_D1_ID" : `DUCKBOT_D1_ID_${name.toUpperCase().replaceAll("-", "_")}`;
  const remoteId = process.env[idKey]?.trim();
  if (remoteId) {
    for (const key of Object.keys(process.env)) {
      if (key === idKey || (key !== "DUCKBOT_D1_ID" && !key.startsWith("DUCKBOT_D1_ID_"))) continue;
      if (process.env[key]?.trim().toLowerCase() === remoteId.toLowerCase())
        throw new Error(`${idKey} must not use the D1 ID of another installation.`);
    }
  }
  return { name, worker, legacy, idKey, remoteId };
}

/** Local KV and Durable Object storage also need a separate root. Keep the original state in place. */
export function localState(root = ".cloudflare/state") {
  const { legacy, name } = installation();
  return legacy ? root : join(root, "installations", name);
}
