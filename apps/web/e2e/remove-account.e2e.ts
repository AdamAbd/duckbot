import { createApiClient } from "@duckbot/data";
import { expect, it, vi } from "vite-plus/test";
import { startServers } from "./servers";

it("removes the account and lets the same email start again with no Memory", async () => {
  const servers = await startServers({
    webPort: 3294,
    emulatePort: 4297,
    fakePort: 4397,
    env: { ACCOUNT_DELETION: "on", E2E_SHORT_REMOVAL: "on" },
  });
  try {
    let token: string | null = null;
    const api = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    const signup = {
      name: "Alex Adams",
      email: `remove-${crypto.randomUUID()}@example.test`,
      password: "password-e2e-1",
    };
    await api.signUpEmail(signup);
    const first = (await api.me()).user.id;
    await api.addLongTerm("chief-of-staff", "The User likes ducks.");
    await api.deleteAccount(signup.email);
    await vi.waitFor(
      async () => {
        await api.signUpEmail(signup);
        expect(token).toBeTruthy();
      },
      { timeout: 90000, interval: 3000 },
    );
    expect((await api.me()).user.id).not.toBe(first);
    expect(JSON.stringify(await api.listLongTerm("chief-of-staff"))).not.toContain("The User likes ducks.");
  } finally {
    servers.stop();
  }
}, 150000);
