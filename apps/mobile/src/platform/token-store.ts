import type { TokenStore } from "@duckbot/data";
import * as SecureStore from "expo-secure-store";

/** SecureStore key of the Better Auth bearer token (Android Keystore-backed). */
export const TOKEN_KEY = "duckbot.bearer";

export function createSecureTokenStore(key: string = TOKEN_KEY): TokenStore {
  return {
    getToken: () => SecureStore.getItemAsync(key),
    setToken: (token) => SecureStore.setItemAsync(key, token),
    clearToken: () => SecureStore.deleteItemAsync(key),
  };
}
