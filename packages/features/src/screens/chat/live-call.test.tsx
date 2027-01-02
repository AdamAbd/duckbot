// @vitest-environment jsdom
import { API, ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";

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
  vi.useRealTimers();
  cleanup();
  mic.remove();
  vi.unstubAllGlobals();
});

function open(expiresAt = Date.now() + 300000) {
  const storage = fakeStorage();
  const close = vi.fn();
  const channel = {
    onmessage: (_event: MessageEvent) => {},
    onerror: () => {},
    onclose: () => {},
    onopen: () => {},
    send: vi.fn(),
    close: vi.fn(),
    readyState: "open",
  };
  const peer = { connectionState: "connected", onconnectionstatechange: () => {} };
  vi.stubGlobal(
    "RTCPeerConnection",
    class {
      get connectionState() {
        return peer.connectionState;
      }
      set onconnectionstatechange(handler: () => void) {
        peer.onconnectionstatechange = handler;
      }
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
  const saveCall = vi.fn(async (_bot: string, _words: string) => ({ id: "saved" }));
  const client = fakeClient({
    liveTools: async () => [],
    saveCall,
    me: async () => ({ user: USER, bots: [] }),
    liveToken,
  } as never);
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
  const emit = (event: object) => channel.onmessage(new MessageEvent("message", { data: JSON.stringify(event) }));
  const say = (transcript: string) =>
    emit({ type: "conversation.item.input_audio_transcription.completed", transcript });
  return {
    peer,
    channel,
    say,
    emit,
    saveCall,
    onClose,
    liveToken,
    close,
    exchange,
    qc,
    storage,
    change: () => view.rerender(page("other")),
  };
}
it("starts nothing on Not now", async () => {
  const { liveToken } = open();
  expect(await screen.findByText("Approvals need a tap")).toBeTruthy();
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

async function connectedCall() {
  const call = open();
  fireEvent.click(await screen.findByText("Start"));
  await screen.findByText("Listening");
  return call;
}

it.each(["channel error", "channel close", "peer failure"])("saves the last words once on %s", async (failure) => {
  const { channel, peer, say, saveCall, onClose, close } = await connectedCall();
  act(() => {
    say("One last word.");
    if (failure === "channel error") channel.onerror();
    if (failure === "channel close") channel.onclose();
    if (failure === "peer failure") {
      peer.connectionState = "failed";
      peer.onconnectionstatechange();
    }
  });
  await waitFor(() => expect(onClose).toHaveBeenCalledWith("ended"));
  act(() => channel.onclose());
  expect(saveCall).toHaveBeenCalledExactlyOnceWith("chief", "You: One last word.");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalled();
  expect(mic.open()).toBe(0);
});

it("keeps listening after a recoverable OpenAI error", async () => {
  const { emit, say, onClose, saveCall } = await connectedCall();
  act(() => emit({ type: "error", error: { type: "invalid_request_error", message: "Invalid event" } }));
  expect(onClose).not.toHaveBeenCalled();
  expect(mic.open()).toBe(1);
  act(() => say("Still here."));
  fireEvent.click(screen.getByLabelText("End call"));
  expect(saveCall).toHaveBeenCalledExactlyOnceWith("chief", "You: Still here.");
});

it("saves a long call at speaker boundaries without dropping words", async () => {
  const { say, saveCall } = await connectedCall();
  const first = "word ".repeat(5000).trim();
  const last = "more ".repeat(2500).trim();
  act(() => {
    say(first);
    say(last);
  });
  fireEvent.click(screen.getByLabelText("End call"));
  const words = "You: " + first + "\n\nYou: " + last;
  expect(saveCall).toHaveBeenCalledExactlyOnceWith("chief", words);
  expect(API.saveCall.body.safeParse({ words }).success).toBe(true);
});

it("allows a brief peer interruption but ends a sustained one", async () => {
  const { peer, onClose, say, saveCall } = await connectedCall();
  vi.useFakeTimers();
  act(() => {
    peer.connectionState = "disconnected";
    peer.onconnectionstatechange();
    vi.advanceTimersByTime(1000);
    peer.connectionState = "connected";
    peer.onconnectionstatechange();
    vi.advanceTimersByTime(11000);
  });
  expect(onClose).not.toHaveBeenCalled();
  expect(mic.open()).toBe(1);
  act(() => {
    say("After recovery");
    peer.connectionState = "disconnected";
    peer.onconnectionstatechange();
    vi.advanceTimersByTime(10000);
  });
  expect(onClose).toHaveBeenCalledExactlyOnceWith("ended");
  expect(saveCall).toHaveBeenCalledExactlyOnceWith("chief", "You: After recovery");
  expect(mic.open()).toBe(0);
});
