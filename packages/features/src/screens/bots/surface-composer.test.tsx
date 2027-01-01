// @vitest-environment jsdom
import { ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { splitChatFiles, type ChatFile, type SurfaceQuote } from "@duckbot/domain";
import type { ComposerProps } from "@duckbot/ui";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { Providers, Signed, USER, fakeClient, fakeStorage } from "../settings/test-utils";
import { NavigationProvider } from "../../navigation";
import type { Deliver } from "../chat/outbox";
import { SurfaceComposer, type SurfaceComposerHandle } from "./surface-composer";

/** The native editor is in a WebView: its reports come late, also after a new mount. */
const mounts: ComposerProps[] = [];
vi.mock("@duckbot/ui", async (original) => {
  const { useState } = await import("react");
  return {
    ...(await original<typeof import("@duckbot/ui")>()),
    Composer: function FakeComposer(props: ComposerProps) {
      const [index] = useState(() => mounts.length);
      mounts[index] = props;
      return <>{props.docked}</>;
    },
  };
});

afterEach(() => {
  cleanup();
  mounts.length = 0;
});

async function setup(user: object = USER) {
  let fail!: (error: Error) => void;
  const deliver = vi
    .fn<(text: string, key: string) => Promise<unknown>>()
    .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
    .mockResolvedValue({ ok: true });
  render(
    <Providers client={fakeClient({ me: async () => ({ user, bots: [] }) })}>
      <NavigationProvider value={{ pathname: "/groups/one", search: {}, hash: "", navigate: () => {}, back: () => {} }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <Signed>
            <SurfaceComposer place="group:grp_1" draftKey="draft" placeholder="Message" deliver={deliver} />
          </Signed>
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
  await waitFor(() => expect(mounts).toHaveLength(1));
  act(() => mounts[0]!.onSubmit?.({ markdown: "First", mentions: [] }));
  return { deliver, fail: () => act(async () => fail(new Error("network"))) };
}

it("ignores a late report of the cleared editor", async () => {
  const { fail } = await setup();
  const old = mounts[0]!;
  await fail();
  expect(mounts[1]!.defaultValue).toBe("First");
  act(() => old.onChange?.(""));
  expect(mounts).toHaveLength(2);
  expect(mounts[1]!.defaultValue).toBe("First");
});

it("puts newer text back when its report comes after the failed text returned", async () => {
  const { fail } = await setup();
  const old = mounts[0]!;
  await fail();
  act(() => old.onChange?.("Newer"));
  expect(mounts[2]!.defaultValue).toBe("Newer");
  expect(screen.getByRole("alert").textContent).toContain("First");
});

it("does not put the text back when its first report comes after Retry", async () => {
  const { deliver, fail } = await setup();
  await fail();
  const returned = mounts[1]!;
  await act(async () => screen.getByRole("button", { name: "Retry" }).click());
  act(() => returned.onChange?.("First"));
  expect(mounts).toHaveLength(3);
  expect(mounts[2]!.defaultValue).toBeUndefined();
  expect(deliver.mock.calls.map(([text]) => text)).toEqual(["First", "First"]);
  expect(deliver.mock.calls[1]![1]).toBe(deliver.mock.calls[0]![1]);
});

it("gives the Composer the keyboard of the app, for Reply in a Group, a Channel or a Thread", async () => {
  const showKeyboard = vi.fn();
  render(
    <Providers client={fakeClient({ me: async () => ({ user: USER, bots: [] }) })}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), showKeyboard }}>
        <NavigationProvider
          value={{ pathname: "/groups/one", search: {}, hash: "", navigate: () => {}, back: () => {} }}
        >
          <FeaturesRoot config={{ storage: fakeStorage() }}>
            <Signed>
              <SurfaceComposer place="group:grp_1" draftKey="draft" placeholder="Message" deliver={vi.fn<Deliver>()} />
            </Signed>
          </FeaturesRoot>
        </NavigationProvider>
      </PlatformProvider>
    </Providers>,
  );
  await waitFor(() => expect(mounts.at(-1)?.showKeyboard).toBe(showKeyboard));
});

describe("Quote (#52)", () => {
  const SAM: SurfaceQuote = { messageId: "m1", author: "bot", kind: "message", text: "Sam is free", botId: "bot_2" };
  const LEE: SurfaceQuote = { ...SAM, messageId: "m2", text: "Lee is free" };

  async function quoteSetup(store = new Map<string, string>()) {
    const deliver = vi.fn<Deliver>().mockResolvedValue({ ok: true });
    const handle: { current: SurfaceComposerHandle | null } = { current: null };
    render(
      <Providers client={fakeClient({ me: async () => ({ user: USER, bots: [] }) })}>
        <NavigationProvider
          value={{ pathname: "/groups/one", search: {}, hash: "", navigate: () => {}, back: () => {} }}
        >
          <FeaturesRoot config={{ storage: fakeStorage(store) }}>
            <Signed>
              <SurfaceComposer
                place="group:grp_1"
                draftKey="draft"
                placeholder="Message"
                deliver={deliver}
                authorOf={() => "Research Bot"}
                handleRef={handle}
              />
            </Signed>
          </FeaturesRoot>
        </NavigationProvider>
      </Providers>,
    );
    await waitFor(() => expect(handle.current).toBeTruthy());
    const now = () => mounts.at(-1)!;
    return {
      store,
      deliver,
      quote: () => now().quote,
      reply: (quote: SurfaceQuote) => act(() => handle.current!.reply(quote)),
      unquote: () => act(() => now().onRemoveQuote?.()),
      type: (text: string) => act(() => now().onChange?.(text)),
      send: (markdown: string) => act(async () => now().onSubmit?.({ markdown, mentions: [] })),
      retry: () => act(async () => screen.getByRole("button", { name: "Retry" }).click()),
    };
  }

  it("names the author, goes out one time, and does not stay for the next message", async () => {
    const t = await quoteSetup();
    t.reply(SAM);
    expect(t.quote()).toEqual({ text: "Sam is free", authorName: "Research Bot" });
    await t.send("Yes");
    expect(t.quote()).toBeUndefined();
    await t.send("Next");
    expect(t.deliver.mock.calls.map(([text, , quote]) => [text, quote])).toEqual([
      ["Yes", SAM],
      ["Next", undefined],
    ]);
  });

  it("returns with the failed text, and Retry sends the same Quote with the same key", async () => {
    const t = await quoteSetup();
    t.deliver.mockRejectedValueOnce(new Error("network"));
    t.reply(SAM);
    await t.send("Yes");
    expect(mounts.at(-1)!.defaultValue).toBe("Yes");
    expect(t.quote()).toMatchObject({ text: "Sam is free" });
    await t.retry();
    expect(t.deliver.mock.calls[1]).toEqual(t.deliver.mock.calls[0]);
    expect(t.quote()).toBeUndefined();
  });

  it("another Quote on the returned text makes a new message, and the first Quote again does not", async () => {
    const t = await quoteSetup();
    t.deliver.mockRejectedValue(new Error("network"));
    t.reply(SAM);
    await t.send("Yes");
    t.reply(LEE);
    expect(screen.queryByRole("alert")).toBeNull();
    await t.send("Yes");
    t.unquote();
    t.reply(LEE);
    await t.send("Yes");
    const keys = t.deliver.mock.calls.map(([, key]) => key);
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys[2]).toBe(keys[1]);
    expect(t.deliver.mock.calls.map(([, , quote]) => quote?.text)).toEqual([
      "Sam is free",
      "Lee is free",
      "Lee is free",
    ]);
  });

  it("keeps the Quote after an edit of the returned text", async () => {
    const t = await quoteSetup();
    t.deliver.mockRejectedValueOnce(new Error("network"));
    t.reply(SAM);
    await t.send("Yes");
    t.type("Yes, please");
    expect(t.quote()).toMatchObject({ text: "Sam is free" });
    await t.send("Yes, please");
    expect(t.deliver.mock.calls[1]![2]).toEqual(SAM);
    expect(t.deliver.mock.calls[1]![1]).not.toBe(t.deliver.mock.calls[0]![1]);
  });

  it("does not put a failed text into a Composer with a new Quote", async () => {
    const t = await quoteSetup();
    let fail!: (error: Error) => void;
    t.deliver.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    await t.send("First");
    t.reply(SAM);
    await act(async () => fail(new Error("network")));
    expect(t.quote()).toMatchObject({ text: "Sam is free" });
    expect(screen.getByRole("alert").textContent).toContain("First");
  });

  it("stays after a reload, in the draft and in a failed message", async () => {
    const first = await quoteSetup();
    first.reply(SAM);
    cleanup();
    const second = await quoteSetup(first.store);
    expect(second.quote()).toMatchObject({ text: "Sam is free", authorName: "Research Bot" });
    second.deliver.mockRejectedValueOnce(new Error("network"));
    await second.send("Yes");
    const [, key] = second.deliver.mock.calls[0]!;
    cleanup();
    const third = await quoteSetup(first.store);
    await third.retry();
    expect(third.deliver).toHaveBeenCalledExactlyOnceWith("Yes", key, SAM);
  });
});

it("uses the send key of the account (Group, Channel post, and Thread reply)", async () => {
  await setup({ ...USER, sendWith: "mod-enter" });
  expect(mounts[0]!.sendWith).toBe("mod-enter");
});

describe("files (#51)", () => {
  const picked = {
    name: "plan.txt",
    size: 2,
    type: "text/plain",
    arrayBuffer: async () => new TextEncoder().encode("ok").buffer,
  } as unknown as File;

  /** The User attaches a file and selects Send during its upload. */
  async function sendDuringUpload() {
    let upload!: { place: string; id: string; resolve: () => void };
    const removeChatFile = vi.fn(async (_place: string, _id: string) => ({ ok: true }));
    const deliver = vi.fn<(text: string, key: string) => Promise<unknown>>().mockResolvedValue({ ok: true });
    const client = fakeClient({
      me: async () => ({ user: USER, bots: [] }),
      removeChatFile,
      uploadChatFile: (place: string, { id, name, mime, size }: ChatFile) =>
        new Promise((resolve) => (upload = { place, id, resolve: () => resolve({ id, name, mime, size }) })),
    });
    const view = render(
      <Providers client={client}>
        <NavigationProvider
          value={{ pathname: "/groups/one", search: {}, hash: "", navigate: () => {}, back: () => {} }}
        >
          <FeaturesRoot config={{ storage: fakeStorage() }}>
            <Signed>
              <SurfaceComposer place="group:grp_1" draftKey="draft" placeholder="Message" deliver={deliver} />
            </Signed>
          </FeaturesRoot>
        </NavigationProvider>
      </Providers>,
    );
    await waitFor(() => expect(mounts).toHaveLength(1));
    await act(async () => mounts.at(-1)!.onAttach?.([picked]));
    await waitFor(() => expect(upload).toBeTruthy());
    await act(async () => mounts.at(-1)!.onSubmit?.({ markdown: "Read this", mentions: [], kept: true }));
    expect(mounts.at(-1)!.sending).toBeTruthy();
    expect(deliver).not.toHaveBeenCalled();
    return { view, deliver, removeChatFile, upload, ready: () => act(async () => upload.resolve()) };
  }
  const sent = (deliver: { mock: { calls: [string, string][] } }) =>
    deliver.mock.calls.map(([text]) => splitChatFiles(text));

  it("sends the message one time when its file is ready", async () => {
    const t = await sendDuringUpload();
    expect(t.upload.place).toBe("group:grp_1");
    await t.ready();
    expect(sent(t.deliver)).toEqual([{ text: "Read this", files: [expect.objectContaining({ id: t.upload.id })] }]);
    expect(mounts.at(-1)).toMatchObject({ sending: undefined, attachments: [] });
  });

  it("sends the message one time after the User left the page", async () => {
    const t = await sendDuringUpload();
    t.view.unmount();
    await t.ready();
    await waitFor(() => expect(t.deliver).toHaveBeenCalledOnce());
    expect(sent(t.deliver)[0]).toMatchObject({ text: "Read this", files: [{ id: t.upload.id }] });
    expect(t.removeChatFile).not.toHaveBeenCalled();
  });

  it("shows a failed message with its file, and Retry sends the same message", async () => {
    const t = await sendDuringUpload();
    t.deliver.mockRejectedValueOnce(new Error("network"));
    await t.ready();
    await screen.findByText("Read this");
    await act(async () => screen.getByRole("button", { name: "Retry" }).click());
    expect(t.deliver).toHaveBeenCalledTimes(2);
    expect(t.deliver.mock.calls[1]).toEqual(t.deliver.mock.calls[0]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Discard deletes the files only when the server refused the message", async () => {
    const lost = await sendDuringUpload();
    lost.deliver.mockRejectedValueOnce(new Error("network"));
    await lost.ready();
    await act(async () => (await screen.findByRole("button", { name: "Discard" })).click());
    // The server can have the message.
    expect(lost.removeChatFile).not.toHaveBeenCalled();
    cleanup();
    mounts.length = 0;

    const refused = await sendDuringUpload();
    refused.deliver.mockRejectedValueOnce(new ApiError(400, "bad_request", "Attach it again."));
    await refused.ready();
    await screen.findByText("Attach it again.");
    await act(async () => screen.getByRole("button", { name: "Discard" }).click());
    expect(refused.removeChatFile).toHaveBeenCalledWith("group:grp_1", refused.upload.id);
  });
});
