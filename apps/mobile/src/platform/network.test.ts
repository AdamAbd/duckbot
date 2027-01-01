import { onlineManager } from "@tanstack/react-query";
import { expect, it, vi } from "vite-plus/test";
import { watchNetwork } from "./network";

const network = vi.hoisted(() => ({
  getNetworkStateAsync: vi.fn(),
  addNetworkStateListener: vi.fn(),
}));
vi.mock("expo-network", () => network);

it("uses the latest phone state even when the initial network check finishes late", async () => {
  const remove = vi.fn();
  network.addNetworkStateListener.mockReturnValue({ remove });
  network.getNetworkStateAsync.mockResolvedValue({ isConnected: true });
  const stop = watchNetwork();
  const change = network.addNetworkStateListener.mock.calls[0]![0];
  change({ isConnected: false });
  await Promise.resolve();
  expect(onlineManager.isOnline()).toBe(false);
  change({ isConnected: true, isInternetReachable: false });
  expect(onlineManager.isOnline()).toBe(false);
  change({ isConnected: true });
  expect(onlineManager.isOnline()).toBe(true);
  stop();
  expect(remove).toHaveBeenCalledOnce();
});
