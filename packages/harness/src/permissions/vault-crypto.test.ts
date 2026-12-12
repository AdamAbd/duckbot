import { describe, expect, it } from "vite-plus/test";
import {
  DEV_VAULT_MASTER_KEY,
  fromBase64,
  importMasterKey,
  openSecret,
  resolveMasterKey,
  sealSecret,
  secretAad,
} from "./vault-crypto";

describe("Vault envelope encryption", () => {
  it("dev master key is 32 bytes", () => {
    expect(fromBase64(DEV_VAULT_MASTER_KEY).length).toBe(32);
  });

  it("round-trips and never stores plaintext", async () => {
    const master = await importMasterKey(DEV_VAULT_MASTER_KEY);
    const aad = secretAad("u1", "sec_1", "OPENAI_API_KEY");
    const sealed = await sealSecret(master, "sk-test-value-1234", aad);
    expect(JSON.stringify(sealed)).not.toContain("sk-test");
    expect(await openSecret(master, sealed, aad)).toBe("sk-test-value-1234");
  });

  it("rejects a ciphertext moved to another row (AAD)", async () => {
    const master = await importMasterKey(DEV_VAULT_MASTER_KEY);
    const sealed = await sealSecret(master, "sk-test-value-1234", secretAad("u1", "sec_1", "A_KEY"));
    await expect(openSecret(master, sealed, secretAad("u2", "sec_1", "A_KEY"))).rejects.toThrow();
  });

  it("uses the dev key only in development", async () => {
    await expect(resolveMasterKey({ ENVIRONMENT: "development" })).resolves.toBeDefined();
    await expect(resolveMasterKey({ ENVIRONMENT: "production" })).rejects.toThrow();
  });
});
