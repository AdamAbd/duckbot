// @vitest-environment jsdom
import type { ComposerProps } from "@duckbot/ui";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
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
          <SurfaceComposer draftKey="draft" placeholder="Message" deliver={deliver} />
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
