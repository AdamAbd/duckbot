import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

for (const file of ["bot/bot-agent", "hub/user-hub", "groups/group-do", "channels/channel-do", "relay/desktop-relay"]) {
  it(`uses native async methods for every public RPC in ${file}`, () => {
    const source = readFileSync(join(import.meta.dirname, `${file}.ts`), "utf8");
    const body = source.split(/export class \w+ extends (?:Agent|DurableObject)</)[1]!.split("\n}")[0]!;
    const methods = body.matchAll(/^  (?:public )?(\w+)\s*(?:<|\()/gm);
    expect(Array.from(methods, ([, name]) => name).filter((name) => name !== "constructor")).toEqual([]);
  });
}
