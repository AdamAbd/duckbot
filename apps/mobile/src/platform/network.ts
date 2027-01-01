import { onlineManager } from "@tanstack/react-query";
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";

export function watchNetwork() {
  let initial = true;
  const update = (state: NetworkState) => {
    initial = false;
    // Not `isInternetReachable`: Android can report false on a VPN or a company network that works.
    onlineManager.setOnline(state.isConnected !== false);
  };
  const subscription = addNetworkStateListener(update);
  void getNetworkStateAsync()
    .then((state) => {
      if (initial) update(state);
    })
    .catch(() => {
      // A later network event can still report the connection.
    });
  return () => {
    initial = false;
    subscription.remove();
  };
}
