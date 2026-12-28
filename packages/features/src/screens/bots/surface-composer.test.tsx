// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { splitChatFiles, type ChatFile } from "@duckbot/domain";
import type { ComposerProps } from "@duckbot/ui";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { Providers, Signed, USER, fakeClient, fakeStorage } from "../settings/test-utils";
import { SurfaceComposer } from "./surface-composer";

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
      <FeaturesRoot config={{ storage: fakeStorage() }}>
        <Signed>
          <SurfaceComposer place="group:grp_1" draftKey="draft" placeholder="Message" deliver={deliver} />
        </Signed>
      </FeaturesRoot>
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
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <Signed>
            <SurfaceComposer place="group:grp_1" draftKey="draft" placeholder="Message" deliver={deliver} />
          </Signed>
        </FeaturesRoot>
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
