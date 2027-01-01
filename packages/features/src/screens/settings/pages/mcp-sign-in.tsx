import { queryKeys, useCancelMcpSignIn, useMcpSignIn, usePlatform } from "@duckbot/data";
import type { McpSignIn } from "@duckbot/domain";
import { Box, Button, Icon, ListCard, ListRow, PLATFORM, Text } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Globe } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { hostOf } from "../catalog";
import { errorMessage } from "../parts";

/**
 * The sign-in of a server on the page of its vendor. The User opens the page with a click, so no
 * browser blocks it. When this page goes away, the sign-in stops and saves no connection.
 */
export function useSignIn(onDone: (id: string) => void) {
  const platform = usePlatform();
  const qc = useQueryClient();
  const { mutate: cancel } = useCancelMcpSignIn();
  const [signIn, setSignIn] = useState<McpSignIn | null>(null);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data } = useMcpSignIn(opened && signIn ? signIn.id : null);
  /** The sign-in to stop when the page closes. */
  const running = useRef<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const stop = useCallback(() => {
    if (running.current) cancel(running.current);
    running.current = null;
    setSignIn(null);
    setOpened(false);
    setError(null);
  }, [cancel]);
  const start = useCallback((next: McpSignIn) => {
    running.current = next.id;
    setError(null);
    setSignIn(next);
  }, []);
  useEffect(
    () => () => {
      if (running.current) cancel(running.current);
      running.current = null;
    },
    [cancel],
  );
  useEffect(() => {
    if (!data || data.id !== running.current || data.status === "waiting") return;
    if (data.status === "connected") {
      // The review reads the list, and an old list does not have this server. `Back` still stops it here.
      void qc.refetchQueries({ queryKey: queryKeys.mcp, exact: true, type: "all" }).then(() => {
        if (running.current !== data.id) return;
        running.current = null;
        setSignIn(null);
        setOpened(false);
        done.current(data.id);
      });
      return;
    }
    running.current = null;
    setSignIn(null);
    setOpened(false);
    setError(data.problem);
    // A sign-in with a different account of the vendor adds this account.
    void qc.invalidateQueries({ queryKey: queryKeys.mcp, exact: true });
  }, [data, qc]);

  const open = () => {
    if (!signIn) return;
    setOpened(true);
    platform.openExternal(signIn.authorizationUrl, "mcp").catch((e: unknown) => {
      stop();
      setError(errorMessage(e));
    });
  };
  return { signIn, opened, error, start, stop, open };
}

export function SignInCard({ name, flow }: { name: string; flow: ReturnType<typeof useSignIn> }) {
  if (!flow.signIn) return null;
  // The page can be on a different host than the server, so the User sees which one asks.
  const host = hostOf(flow.signIn.authorizationUrl);
  if (flow.opened)
    return (
      <Box className="flex flex-row flex-wrap items-center gap-2">
        <Text className="text-sm text-muted-foreground">Finish the sign-in on the page that opened.</Text>
        <Button variant="link" size="sm" onClick={flow.open}>
          Open it again
          <Icon as={ExternalLink} className="size-3.5" />
        </Button>
      </Box>
    );
  return (
    <ListCard>
      <ListRow
        media={<Icon as={Globe} />}
        className={
          (PLATFORM as string) === "native"
            ? undefined
            : "[&_[data-slot=item-description]]:line-clamp-none [&_[data-slot=item-description]]:wrap-anywhere"
        }
        title={`Sign in to ${name}`}
        description={`${host} asks you to sign in. Duck Bot never sees your password.`}
        actions={
          <Button variant="outline" size="sm" onClick={flow.open}>
            Sign in
          </Button>
        }
      />
    </ListCard>
  );
}
