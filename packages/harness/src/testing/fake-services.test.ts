import { expect, it } from "vite-plus/test";
import { createFakeServices } from "./fake-services";

it("keeps distinct Composio account IDs when an earlier account disconnects", async () => {
  const fake = createFakeServices();
  const connect = () =>
    fake.fetch("https://fake.test/__fake/composio/connect", {
      method: "POST",
      body: JSON.stringify({ toolkit: "gmail" }),
    });
  await connect();
  await connect();
  const [first, second] = fake.state.composioAccounts;
  await fake.fetch(`https://fake.test/api/v3/connected_accounts/${first!.id}`, {
    method: "DELETE",
    headers: { "x-api-key": "sample" },
  });
  await connect();
  expect(fake.state.composioAccounts).toHaveLength(2);
  expect(fake.state.composioAccounts[1]!.id).not.toBe(second!.id);
});
