// @vitest-environment jsdom
import { API, ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider } from "../../navigation";
import { LiveCall, LiveCallCard } from "./live-call";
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

function open(expiresAt = Date.now() + 300000, native = false) {
  const storage = fakeStorage();
  const release = vi.fn();
  let interrupt = () => {};
  const createPeer = vi.fn(() => new RTCPeerConnection());
  const prepare = vi.fn(async (stop: () => void) => {
    interrupt = stop;
    return { createPeer, microphone: mic.getUserMedia, release };
  });
  const platform = {
    ...createBrowserPlatform(),
    ...(native ? { kind: "mobile" as const, prepareLiveCall: prepare } : {}),
  };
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
      addTransceiver = () => ({ sender: { replaceTrack: async () => {} } });
      createOffer = async () => ({ sdp: "offer" });
      setLocalDescription = async () => {};
      setRemoteDescription = async () => channel.onopen();
      close = close;
    },
  );
  const exchange = vi.fn(async () => new Response("answer"));
  vi.stubGlobal("fetch", exchange);
  const liveToken = vi.fn(async () => ({ token: "ek_fake", expiresAt, model: "gpt-realtime" }));
  const liveAction = vi.fn(async () => ({ result: "Done" }));
  const saveCall = vi.fn(async (_bot: string, _words: string) => ({ id: "saved" }));
  const client = fakeClient({
    liveTools: async () => [],
    liveAction,
    saveCall,
    me: async () => ({ user: USER, bots: [] }),
    liveToken,
  } as never);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const page = (bot: string) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={platform}>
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
    createPeer,
    prepare,
    release,
    interrupt: () => interrupt(),
    peer,
    channel,
    liveAction,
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

it.each(["channel error", "channel close", "peer failure"])(
  "gets a new token and saves both sides once after %s",
  async (failure) => {
    const { channel, peer, say, saveCall, liveToken, onClose, liveAction, emit } = await connectedCall();
    const action = {
      type: "response.function_call_arguments.done",
      call_id: "call_1",
      name: "echo_send",
      arguments: "{}",
    };
    await act(async () => {
      say("One last word.");
      emit(action);
    });
    vi.useFakeTimers();
    await act(async () => {
      if (failure === "channel error") channel.onerror();
      if (failure === "channel close") channel.onclose();
      if (failure === "peer failure") {
        peer.connectionState = "failed";
        peer.onconnectionstatechange();
      }
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(liveToken).toHaveBeenCalledTimes(2);
    expect(liveToken).toHaveBeenLastCalledWith("chief", "You: One last word.");
    expect(screen.getByText("Listening")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      emit(action);
      emit({ ...action, call_id: "unexpected_new_id" });
      say("Back again.");
    });
    expect(liveAction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("End call"));
    expect(saveCall).toHaveBeenCalledExactlyOnceWith(
      "chief",
      "You: One last word.\n\nYou: Back again.",
      expect.objectContaining({ lost: false }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  },
);

it("keeps only words and no sound in storage, logs and the save request", async () => {
  const { emit, saveCall, storage, qc } = await connectedCall();
  const audio = "ZHVja2JvdC1zeW50aGV0aWMtYXVkaW8=";
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((key) =>
    vi.spyOn(console, key).mockImplementation(() => {}),
  );
  try {
    act(() => {
      emit({ type: "response.output_item.added", item: { type: "message", id: "reply" } });
      emit({ type: "response.output_audio.delta", delta: audio });
      emit({
        type: "response.done",
        response: {
          output: [{ type: "message", content: [{ type: "output_audio", audio, transcript: "Words only." }] }],
        },
      });
    });
    fireEvent.click(screen.getByLabelText("End call"));
    expect(saveCall).toHaveBeenCalledExactlyOnceWith(
      "chief",
      "Chief: Words only.",
      expect.objectContaining({ lost: false }),
    );
    expect(
      JSON.stringify([
        saveCall.mock.calls,
        storage.keys().map((k) => storage.get(k)),
        qc
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
        logs.map((l) => l.mock.calls),
      ]),
    ).not.toContain(audio);
    expect(API.saveCall.body.safeParse({ words: "hello", audio }).success).toBe(false);
  } finally {
    for (const log of logs) log.mockRestore();
  }
});

it("keeps listening after a recoverable OpenAI error", async () => {
  const { emit, say, onClose, saveCall } = await connectedCall();
  act(() => emit({ type: "error", error: { type: "invalid_request_error", message: "Invalid event" } }));
  expect(onClose).not.toHaveBeenCalled();
  expect(mic.open()).toBe(1);
  act(() => say("Still here."));
  fireEvent.click(screen.getByLabelText("End call"));
  expect(saveCall).toHaveBeenCalledExactlyOnceWith(
    "chief",
    "You: Still here.",
    expect.objectContaining({ lost: false }),
  );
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
  expect(saveCall).toHaveBeenCalledExactlyOnceWith("chief", words, expect.objectContaining({ lost: false }));
  expect(API.saveCall.body.safeParse({ words }).success).toBe(true);
});

it("allows a brief peer interruption and retries after a sustained one", async () => {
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
  expect(onClose).not.toHaveBeenCalled();
  expect(saveCall).not.toHaveBeenCalled();
  expect(screen.getByText("Connecting again…")).toBeTruthy();
  expect(mic.open()).toBe(0);
});

it("keeps the call for exactly one minute when new tokens fail", async () => {
  const { channel, say, liveToken, onClose, saveCall } = await connectedCall();
  vi.useFakeTimers();
  liveToken.mockRejectedValue(new Error("Offline"));
  await act(async () => {
    say("Not yet");
    channel.onclose();
    await vi.advanceTimersByTimeAsync(59999);
  });
  expect(screen.getByText("Connecting again…")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(saveCall).not.toHaveBeenCalled();
  expect(liveToken.mock.calls.length).toBeGreaterThan(1);
  await act(async () => vi.advanceTimersByTimeAsync(1).then(() => {}));
  expect(onClose).toHaveBeenCalledExactlyOnceWith("ended");
  expect(saveCall).toHaveBeenCalledExactlyOnceWith(
    "chief",
    "You: Not yet",
    expect.objectContaining({ lost: true, seconds: 60 }),
  );
});

it("keeps the microphone off when a muted call connects again", async () => {
  const { channel } = await connectedCall();
  fireEvent.click(screen.getByLabelText("Mute"));
  vi.useFakeTimers();
  await act(async () => {
    channel.onclose();
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText("You are muted")).toBeTruthy();
  expect(mic.open()).toBe(0);
  await act(async () => {
    fireEvent.click(screen.getByLabelText("Unmute"));
  });
  expect(mic.open()).toBe(1);
});

it("cancels the retry and saves once on End", async () => {
  const { channel, saveCall, liveToken } = await connectedCall();
  vi.useFakeTimers();
  act(() => channel.onclose());
  fireEvent.click(screen.getByLabelText("End call"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  expect(saveCall).toHaveBeenCalledOnce();
  expect(liveToken).toHaveBeenCalledOnce();
});

it("reads all parts of a saved call when chat loaded only the last message", async () => {
  const call = { id: crypto.randomUUID(), count: 2, lost: true, seconds: 60 };
  const listMessages = vi.fn(async () =>
    ["You: Earlier", "Chief: Last"].map((line) => ({ parts: [{ type: "text", content: "Live Call\n\n" + line }] })),
  );
  render(
    <ApiClientProvider client={fakeClient({ listMessages })}>
      <LiveCallCard bot="chief" call={call} text="Live Call\n\nChief: Last" />
    </ApiClientProvider>,
  );
  expect(screen.getByText("1 minute · Connection lost")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Read the words" }));
  await screen.findByText(/You: Earlier.*Chief: Last/);
  expect(listMessages).toHaveBeenCalledWith("chief", undefined, "call:" + call.id);
});

it("asks on Start and saves Android words on audio focus loss", async () => {
  const { prepare, release, interrupt, say, saveCall } = open(undefined, true);
  const start = await screen.findByText("Start");
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.click(start);
  await screen.findByText("Listening");
  expect(prepare).toHaveBeenCalledOnce();
  act(() => say("Finish this"));
  act(interrupt);
  await waitFor(() =>
    expect(saveCall).toHaveBeenCalledWith("chief", "You: Finish this", expect.objectContaining({ lost: false })),
  );
  expect(mic.open()).toBe(0);
  expect(release).toHaveBeenCalledOnce();
});

it("opens a fresh native peer with the same audio focus and mute setting", async () => {
  const { channel, createPeer, prepare, liveToken, change, release } = open(undefined, true);
  fireEvent.click(await screen.findByText("Start"));
  await screen.findByText("Listening");
  fireEvent.click(screen.getByLabelText("Mute"));
  vi.useFakeTimers();
  await act(async () => {
    channel.onclose();
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(prepare).toHaveBeenCalledOnce();
  expect(createPeer).toHaveBeenCalledTimes(2);
  expect(liveToken).toHaveBeenCalledTimes(2);
  expect(screen.getByText("You are muted")).toBeTruthy();
  expect(mic.open()).toBe(0);
  change();
  expect(release).toHaveBeenCalledOnce();
});
