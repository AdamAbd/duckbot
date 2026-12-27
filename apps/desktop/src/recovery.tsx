import { AuthNotice } from "@duckbot/features";

const messages = {
  startup: ["Desktop could not start", "Restart Desktop to connect to Duck Bot.", "Try again"],
  offline: ["You’re offline", "Check your connection to load your account.", "Try again"],
  server: ["Service error", "Duck Bot cannot start the service. Try again.", "Try again"],
  expired: ["Sign-in link expired", "Start again in Desktop. Use the latest browser window.", "Sign in again"],
  cancelled: ["Sign-in did not finish", "Choose the same sign-in method you use on the web.", "Sign in again"],
  session: ["Sign in to continue", "Use your web account to open your Bots on this Desktop.", "Sign in"],
} as const;

export function credentialStoreMessage(
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
): readonly [string, string, string] {
  if (/Macintosh|Mac OS X/i.test(userAgent)) {
    return ["Allow Keychain access", "Unlock Keychain and let Duck Bot read your session.", "Try again"];
  }
  if (/Linux/i.test(userAgent)) {
    return [
      "Allow Secret Service access",
      "Unlock your Secret Service keyring and let Duck Bot read your session.",
      "Try again",
    ];
  }
  return [
    "Allow credential store access",
    "Unlock your credential store and let Duck Bot read your session.",
    "Try again",
  ];
}

export type RecoveryState = keyof typeof messages | "keychain";

export function Recovery({ state, retry }: { state: RecoveryState; retry: () => void }) {
  const [title, description, label] = state === "keychain" ? credentialStoreMessage() : messages[state];
  return <AuthNotice icon="alert" title={title} description={description} action={{ label, onClick: retry }} />;
}
