import { MCP_APP_CALLBACK_URL, parseMcpAppCallback } from "@duckbot/data";
import { useEffect, useRef, useState } from "react";
import { AuthNotice } from "./auth-notice";

/** The deep link for the app. `null`: the sign-in did not finish, or the fragment is not from Duck Bot. */
export function mcpAppCallback(fragment: string): string | null {
  const answer = parseMcpAppCallback(`${MCP_APP_CALLBACK_URL}?${fragment.slice(1)}`);
  if (!answer?.state.startsWith("app.")) return null;
  const fields = Object.entries(answer).filter((f): f is [string, string] => f[1] !== undefined);
  return `${MCP_APP_CALLBACK_URL}?${new URLSearchParams(fields).toString()}`;
}

/**
 * Browser only: the page after the sign-in to an MCP server. On web it shows only a failure, because a
 * good sign-in opens Settings. For Desktop and mobile it gives the answer to the app.
 */
export function McpReturn() {
  const [callback] = useState(() => mcpAppCallback(window.location.hash));
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    // The one-time code must not stay in the history.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (callback) window.location.assign(callback);
  }, [callback]);
  if (!callback)
    return (
      <AuthNotice
        icon="alert"
        title="The sign-in did not finish"
        description="Return to Duck Bot and try again. You can close this tab."
      />
    );
  return (
    <AuthNotice
      icon="success"
      title="Return to Duck Bot"
      description="Duck Bot finishes the sign-in in the app. You can close this tab."
      action={{ label: "Open Duck Bot", onClick: () => window.location.assign(callback) }}
    />
  );
}
