import { expect, it } from "vite-plus/test";
import { pngSample } from "../../../packages/domain/src/testing/picture-samples";
import { COS, Studio } from "./screens/studio";
import { startServers } from "./servers";

it("keeps accounts, files and Memory separate when two installations use one storage root", async () => {
  const ports = { webPort: 3791, emulatePort: 4791, fakePort: 4792 };
  const north = new Studio(await startServers({ ...ports, env: { DUCKBOT_INSTALLATION: "north" } }), []);
  let picture: string;
  try {
    await north.signUp();
    await north.api.addLongTerm(COS, "The favorite tree is the northern cedar.");
    const saved = await north.api.setAccountPicture(new Blob([pngSample()], { type: "image/png" }));
    picture = saved.picture!;
    expect((await north.api.accountPicture(picture)).type).toBe("image/png");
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
  } finally {
    south.close();
  }
}, 240000);
