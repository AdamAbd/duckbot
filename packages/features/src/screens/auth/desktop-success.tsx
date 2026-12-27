import { DESKTOP_CALLBACK_URL } from "@duckbot/data";
import { useEffect, useRef, useState } from "react";
import { AuthNotice } from "./auth-notice";

/** Accept only the two fields that the Desktop callback needs. */
export function desktopCallback(fragment: string) {
  const params = new URLSearchParams(fragment.slice(1));
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !/^[A-Za-z0-9_-]{8,256}$/.test(state)) return null;
  return DESKTOP_CALLBACK_URL + "?" + new URLSearchParams({ code, state }).toString();
}

/** Browser only. Remove the one-time code from history before opening Desktop. */
export function DesktopSuccess() {
  const [callback, setCallback] = useState(() => desktopCallback(window.location.hash));
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      window.history.replaceState(window.history.state, "", window.location.pathname);
      if (callback) window.location.assign(callback);
    }
    if (!callback) return;
    const timer = window.setTimeout(() => setCallback(null), 60_000);
    return () => window.clearTimeout(timer);
  }, [callback]);

  if (!callback)
    return (
      <AuthNotice
        icon="expired"
        title="This sign-in link expired"
        description="If Desktop did not open, start sign-in again from the app."
      />
    );
  return (
    <AuthNotice
      icon="success"
      title="You’re signed in"
      description="Return to Duck Bot Desktop. You can close this tab."
      action={{ label: "Open Duck Bot", onClick: () => window.location.assign(callback) }}
    />
  );
}
