import { DESKTOP_CALLBACK_URL } from "@duckbot/data";
import {
  AuthLayout,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@duckbot/ui";
import { CircleCheck, Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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

  return (
    <AuthLayout>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">{callback ? <CircleCheck /> : <Clock />}</EmptyMedia>
          <EmptyTitle>{callback ? "You’re signed in" : "This sign-in link expired"}</EmptyTitle>
          <EmptyDescription>
            {callback
              ? "Return to Duck Bot Desktop. You can close this tab."
              : "If Desktop did not open, start sign-in again from the app."}
          </EmptyDescription>
        </EmptyHeader>
        {callback ? (
          <EmptyContent>
            <Button onClick={() => window.location.assign(callback)}>Open Duck Bot</Button>
          </EmptyContent>
        ) : null}
      </Empty>
    </AuthLayout>
  );
}
