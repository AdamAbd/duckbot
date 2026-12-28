import { useApiClient, useMe } from "@duckbot/data";
import { useQuery } from "@tanstack/react-query";
import { useFeaturesConfig } from "../../../app/config";

export type Provider = "google" | "github";

export const METHODS = [
  { id: "google", title: "Google" },
  { id: "credential", title: "Email and password" },
  { id: "github", title: "GitHub" },
] as const;
export const titleOf = (id: string | undefined) => METHODS.find((m) => m.id === id)?.title;
/** The name of the method in a sentence. */
export const inSentence = (title: string) => (title === "Email and password" ? "your email and password" : title);

/** The ways to sign in that this server has, and those that the User linked before. */
export function useSignInMethods() {
  const api = useApiClient();
  const { socialProviders } = useFeaturesConfig();
  const userId = useMe().data?.user.id;
  const accounts = useQuery({
    queryKey: ["sign-in-methods", userId],
    queryFn: () => api.listAccounts(),
    enabled: userId !== undefined,
  });
  const methods = METHODS.map((method) => ({
    ...method,
    linked: accounts.data?.find((a) => a.providerId === method.id),
    available: method.id === "credential" || socialProviders.includes(method.id),
  })).filter((m) => m.linked || m.available);
  return { accounts, methods, usable: methods.filter((m) => m.linked && m.available) };
}
