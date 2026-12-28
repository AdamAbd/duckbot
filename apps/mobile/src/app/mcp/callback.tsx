import { ApiError, useApiClient } from "@duckbot/data";
import { Spinner, toast } from "@duckbot/ui";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { returnFromAuth } from "../../platform/auth";

/**
 * `duckbot://mcp/callback`: the end of a sign-in to an MCP server. The server accepts it only from the
 * session that started it. Then this screen steps back to `Add custom MCP`, which shows the result.
 */
export default function McpCallback() {
  const api = useApiClient();
  // The server checks each field.
  const {
    state = "",
    code,
    iss,
    error,
  } = useLocalSearchParams<{
    state?: string;
    code?: string;
    iss?: string;
    error?: string;
  }>();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void api
      .finishMcpSignIn({ state, code, iss, error })
      .catch((e: unknown) =>
        toast.error(e instanceof ApiError ? e.message : "Could not finish the sign-in. Try again."),
      )
      .then(() => returnFromAuth(router));
  }, [api, state, code, iss, error]);
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Spinner />
    </View>
  );
}
