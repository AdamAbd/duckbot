// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ApiError, type ApiClient } from "./client";
import {
  ApiClientProvider,
  shouldRetryQuery,
  useDelegations,
  useMcpServers,
  useMe,
  useModelSlots,
  useOnboarding,
  useVendors,
} from "./queries";

afterEach(cleanup);

function makeClient(overrides: Partial<Record<keyof ApiClient, (...args: never[]) => unknown>>): ApiClient {
  return new Proxy({} as ApiClient, {
    get(_target, prop: string) {
      const fn = (overrides as Record<string, unknown>)[prop];
      if (fn) return fn;
      return vi.fn(() => Promise.reject(new Error(`unexpected call: ${prop}`)));
    },
  });
}

function Wrapper({
  client,
  queryClient,
  children,
}: {
  client: ApiClient;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={client}>{children}</ApiClientProvider>
    </QueryClientProvider>
  );
}

describe("shouldRetryQuery", () => {
  it("never retries 401, 403, or 404 ApiErrors", () => {
    expect(shouldRetryQuery(0, new ApiError(401, "unauthorized", "Sign in"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(403, "forbidden", "Forbidden"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(404, "not_found", "Not found"))).toBe(false);
  });

  it("retries transient 500 or network errors up to 3 times", () => {
    const serverError = new ApiError(500, "internal", "Oops");
    expect(shouldRetryQuery(0, serverError)).toBe(true);
    expect(shouldRetryQuery(2, serverError)).toBe(true);
    expect(shouldRetryQuery(3, serverError)).toBe(false);
    expect(shouldRetryQuery(0, new Error("network"))).toBe(true);
  });
});

describe("401 query gating", () => {
  it("gates authenticated queries once useMe returns 401", async () => {
    const me = vi.fn().mockRejectedValue(new ApiError(401, "unauthorized", "Sign in to continue"));
    const getOnboarding = vi.fn().mockResolvedValue({});
    const getModelSlots = vi.fn().mockResolvedValue({});
    const listVendors = vi.fn().mockResolvedValue([]);
    const listMcpServers = vi.fn().mockResolvedValue([]);
    const listDelegations = vi.fn().mockResolvedValue([]);
    const client = makeClient({ me, getOnboarding, getModelSlots, listVendors, listMcpServers, listDelegations });
    const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    function Gate() {
      const m = useMe();
      return (
        <div>
          <span>{m.isError ? "guest" : "loading"}</span>
          {m.isError ? <AuthenticatedPanel /> : null}
        </div>
      );
    }

    function AuthenticatedPanel() {
      useOnboarding();
      useModelSlots();
      useVendors();
      useMcpServers();
      useDelegations("chief-of-staff", { refetchInterval: 100 });
      return <span>panel</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Gate />
      </Wrapper>,
    );

    expect(await screen.findByText("guest")).toBeTruthy();
    expect(await screen.findByText("panel")).toBeTruthy();
    expect(me).toHaveBeenCalledTimes(1);
    expect(getOnboarding).not.toHaveBeenCalled();
    expect(getModelSlots).not.toHaveBeenCalled();
    expect(listVendors).not.toHaveBeenCalled();
    expect(listMcpServers).not.toHaveBeenCalled();
    expect(listDelegations).not.toHaveBeenCalled();
  });

  it("does not retry authenticated queries that receive 401 directly", async () => {
    const listVendors = vi.fn().mockRejectedValue(new ApiError(401, "unauthorized", "Expired"));
    const client = makeClient({ listVendors });
    const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    function Panel() {
      const vendors = useVendors();
      return <span>{vendors.isError ? "failed" : "loading"}</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Panel />
      </Wrapper>,
    );

    expect(await screen.findByText("failed")).toBeTruthy();
    expect(listVendors).toHaveBeenCalledTimes(1);
  });

  it("loads authenticated queries normally when useMe succeeds", async () => {
    const me = vi.fn().mockResolvedValue({ user: { id: "u_1" }, bots: [] });
    const listVendors = vi.fn().mockResolvedValue([{ vendor: "openai" }]);
    const client = makeClient({ me, listVendors });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function Panel() {
      useMe();
      const vendors = useVendors();
      return <span>{vendors.data ? `vendors:${vendors.data.length}` : "loading"}</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Panel />
      </Wrapper>,
    );

    await waitFor(() => expect(screen.getByText("vendors:1")).toBeTruthy());
    expect(me).toHaveBeenCalledTimes(1);
    expect(listVendors).toHaveBeenCalledTimes(1);
  });
});
