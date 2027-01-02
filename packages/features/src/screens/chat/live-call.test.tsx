// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider } from "../../navigation";
import { LiveCall } from "./live-call";
import { fakeClient, fakeStorage, Signed, stubDom, USER } from "../settings/test-utils";
import { fakeMicrophone } from "./fake-microphone";

let mic: ReturnType<typeof fakeMicrophone>;
beforeAll(stubDom);
beforeEach(() => {
  mic = fakeMicrophone();
});
afterEach(() => {
  cleanup();
  mic.remove();
  vi.unstubAllGlobals();
});

function open(expiresAt = Date.now() + 300000) {
  const storage = fakeStorage();
  const close = vi.fn();
  const channel = { onopen: () => {}, send: vi.fn(), close: vi.fn(), readyState: "open" };
  vi.stubGlobal(
    "RTCPeerConnection",
    class {
      iceGatheringState = "complete";
      createDataChannel = () => channel;
      addTrack = () => {};
      createOffer = async () => ({ sdp: "offer" });
      setLocalDescription = async () => {};
      setRemoteDescription = async () => channel.onopen();
      close = close;
    },
  );
  const exchange = vi.fn(async () => new Response("answer"));
  vi.stubGlobal("fetch", exchange);
  const liveToken = vi.fn(async () => ({ token: "ek_fake", expiresAt, model: "gpt-realtime" }));
  const client = fakeClient({ me: async () => ({ user: USER, bots: [] }), liveToken } as never);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const page = (bot: string) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>
          <NavigationProvider
            value={{ pathname: "/chat/" + bot, search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}
          >
            <FeaturesRoot config={{ storage }}>
              <Signed>
                {bot === "chief" ? (
                  <LiveCall bot={bot} name="Chief" character="chief-of-staff" voice="marin" onClose={onClose} />
                ) : (
                  <p>Another chat</p>
                )}
              </Signed>
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
  const view = render(page("chief"));
  return { onClose, liveToken, close, exchange, qc, storage, change: () => view.rerender(page("other")) };
}
it("starts nothing on Not now", async () => {
  const { liveToken } = open();
  fireEvent.click(await screen.findByText("Not now"));
  expect(liveToken).not.toHaveBeenCalled();
  expect(mic.open()).toBe(0);
});
it("reports a blocked microphone and closes the peer", async () => {
  mic.getUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  const { onClose, close, exchange } = open();
  fireEvent.click(await screen.findByText("Start"));
  await waitFor(() => expect(onClose).toHaveBeenCalledWith("blocked"));
  expect(close).toHaveBeenCalled();
  expect(exchange).not.toHaveBeenCalled();
});
it("refuses an expired token before opening WebRTC", async () => {
  const { exchange, onClose } = open(Date.now() - 1);
  fireEvent.click(await screen.findByText("Start"));
  await waitFor(() => expect(onClose).toHaveBeenCalledWith("failed"));
  expect(exchange).not.toHaveBeenCalled();
  expect(mic.open()).toBe(0);
});
it.each(["End", "pagehide", "logout", "chat"])("closes the microphone and peer on %s", async (exit) => {
  const { close, qc, storage, change, onClose } = open();
  fireEvent.click(await screen.findByText("Start"));
  await screen.findByText("Listening");
  expect(mic.open()).toBe(1);
  fireEvent.click(screen.getByLabelText("Mute"));
  expect(screen.getByText("You are muted")).toBeTruthy();
  expect(
    JSON.stringify(
      qc
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain("ek_fake");
  expect(
    storage
      .keys()
      .map((k) => storage.get(k))
      .join(),
  ).not.toContain("ek_fake");
  if (exit === "End") fireEvent.click(screen.getByLabelText("End call"));
  if (exit === "pagehide")
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
  if (exit === "logout") act(() => deleteUserText(storage, USER.id));
  if (exit === "chat") change();
  if (exit === "pagehide") expect(onClose).toHaveBeenCalled();
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(mic.open()).toBe(0);
});
