import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { jpegSample, pngSample } from "../../../packages/domain/src/testing/picture-samples";
import { COS, Studio } from "./screens/studio";
import { startServers } from "./servers";

// A different User ID could hide a shared store from the API. Check the local stores themselves.
function persisted(root: string, installation: string) {
  const folder = join(root, "installations", installation);
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
  const pictures: Buffer[] = [];
  const memories: string[] = [];
  for (const file of files) {
    const path = join(file.parentPath, file.name);
    if (file.parentPath.endsWith("/blobs")) pictures.push(readFileSync(path));
    if (!file.parentPath.includes("BotAgent") || !file.name.endsWith(".sqlite")) continue;
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'long_term_memory'").get()) continue;
      for (const row of db.prepare("SELECT content FROM long_term_memory").all()) memories.push(String(row.content));
    } finally {
      db.close();
    }
  }
  return { pictures, memories };
}

it("keeps accounts, files and Memory separate when two installations use one storage root", async () => {
  const ports = { webPort: 3791, emulatePort: 4791, fakePort: 4792 };
  const north = new Studio(await startServers({ ...ports, env: { DUCKBOT_INSTALLATION: "north" } }), []);
  let picture: string;
  let northBytes: Buffer;
  try {
    await north.signUp();
    await north.api.addLongTerm(COS, "The favorite tree is the northern cedar.");
    const saved = await north.api.setAccountPicture(new Blob([pngSample()], { type: "image/png" }));
    picture = saved.picture!;
    northBytes = Buffer.from(await (await north.api.accountPicture(picture)).arrayBuffer());
    expect(await north.api.listLongTerm(COS, "cedar")).toMatchObject([
      { content: "The favorite tree is the northern cedar." },
    ]);
  } finally {
    north.close();
  }

  // Both Users register with the same email. Only the installation name changes.
  const south = new Studio(
    await startServers({
      ...ports,
      env: { DUCKBOT_INSTALLATION: "south", DUCKBOT_E2E_STATE: north.servers.stateDir },
    }),
    [],
  );
  try {
    await south.signUp();
    expect((await south.api.me()).user.picture).toBeNull();
    await expect(south.api.accountPicture(picture)).rejects.toMatchObject({ status: 404 });
    expect(await south.api.listLongTerm(COS)).toEqual([]);
    await south.api.addLongTerm(COS, "The favorite tree is the southern pine.");
    const saved = await south.api.setAccountPicture(new Blob([jpegSample()], { type: "image/jpeg" }));
    const southBytes = Buffer.from(await (await south.api.accountPicture(saved.picture!)).arrayBuffer());
    const root = north.servers.stateDir;
    const a = persisted(root, "north");
    const b = persisted(root, "south");
    expect(a.memories).toEqual(["The favorite tree is the northern cedar."]);
    expect(a.pictures.some((bytes) => bytes.equals(northBytes))).toBe(true);
    expect(a.pictures.some((bytes) => bytes.equals(southBytes))).toBe(false);
    expect(b.pictures.some((bytes) => bytes.equals(southBytes))).toBe(true);
    expect(b.memories).toEqual(["The favorite tree is the southern pine."]);
    expect(b.pictures.some((bytes) => bytes.equals(northBytes))).toBe(false);
  } finally {
    south.close();
  }
}, 240000);
