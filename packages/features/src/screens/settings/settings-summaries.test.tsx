// @vitest-environment jsdom
import { queryKeys } from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { settingsTabs } from "./settings-route";

afterEach(cleanup);

it("shows the saved notification choice, Bot count and lowest current limit without a request", () => {
  const cache = new QueryClient();
  cache.setQueryData(queryKeys.notificationSettings, { needsYou: true, doneWhileAway: false });
  cache.setQueryData(queryKeys.bots, [{ id: "chief" }, { id: "research" }]);
  cache.setQueryData(queryKeys.usage(7), {
    codingAgents: {
      snapshots: [
        {
          checkedAt: new Date().toISOString(),
          fiveHourPercent: 33,
          sevenDayPercent: 66,
        },
      ],
    },
  });
  const tabs = settingsTabs(true);
  const { result } = renderHook(
    () => {
      const useChoice = tabs.find((t) => t.id === "notifications")?.useStatus;
      const useCount = tabs.find((t) => t.id === "bots")?.useStatus;
      const useLimit = tabs.find((t) => t.id === "usage")?.useStatus;
      return [useChoice?.()?.value, useCount?.()?.value, useLimit?.()?.value];
    },
    { wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider> },
  );
  expect(result.current).toEqual(["Needs you", "2", "34% left"]);
  expect(cache.isFetching()).toBe(0);
});
