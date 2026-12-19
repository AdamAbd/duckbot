import { createContext, useContext, type ReactNode } from "react";
import type { OAuthStates } from "./auth/desktop-oauth";

export type SocialProvider = "google" | "github";

/** Desktop-only app settings (not a Platform capability, not data). */
export interface DesktopContext {
  apiBaseUrl: string;
  hasSession: () => boolean;
  clearSession: () => Promise<void>;
  socialProviders: SocialProvider[];
  oauthStates: OAuthStates;
}

const Context = createContext<DesktopContext | null>(null);

export function DesktopContextProvider({ value, children }: { value: DesktopContext; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDesktopContext(): DesktopContext {
  const value = useContext(Context);
  if (!value) throw new Error("useDesktopContext needs <DesktopContextProvider>");
  return value;
}
