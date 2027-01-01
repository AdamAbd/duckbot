import { readFileSync } from "node:fs";
import { expect, it, vi } from "vite-plus/test";

const SOURCE = readFileSync(new URL("../public/push-sw.js", import.meta.url), "utf8");

function loadWorker(self: object, fetch: unknown) {
  // oxlint-disable-next-line no-new-func -- run the public script with the test browser
  new Function("self", "fetch", SOURCE)(self, fetch);
}

/** One click on a notification in the real service worker file. */
async function click(windows: object[], action = "") {
  const handlers = new Map<string, (event: object) => void>();
  const openWindow = vi.fn(async () => null);
  const self = {
    addEventListener: (name: string, handler: (event: object) => void) => handlers.set(name, handler),
    clients: {
      // The browser hides a page that the worker does not control, if the worker does not ask for it.
      matchAll: async (query: { includeUncontrolled?: boolean }) =>
        windows.filter((w) => query.includeUncontrolled || !("uncontrolled" in w)),
      openWindow,
    },
  };
  const fetch = vi.fn(async () => ({ ok: true }));
  loadWorker(self, fetch);
  const waits: Promise<unknown>[] = [];
  handlers.get("notificationclick")!({
    action,
    notification: { close() {}, data: { url: "/desk?item=desk_1", approval: { bot: "alex", id: "apr_1" } } },
    waitUntil: (work: Promise<unknown>) => waits.push(work),
  });
  await Promise.all(waits);
  return { openWindow, fetch };
}

it("opens the item in the open window, and a click alone never answers", async () => {
  const page = { focus: vi.fn(async () => page), navigate: vi.fn(async () => page) };
  const { openWindow, fetch } = await click([page]);
  expect(page.focus).toHaveBeenCalled();
  expect(page.navigate).toHaveBeenCalledWith("/desk?item=desk_1");
  expect(openWindow).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("opens a new window when there is none, or when it cannot move the open one", async () => {
  expect((await click([])).openWindow).toHaveBeenCalledWith("/desk?item=desk_1");
  const page = { uncontrolled: true, focus: vi.fn(async () => page), navigate: vi.fn() };
  expect((await click([page])).openWindow).toHaveBeenCalledWith("/desk?item=desk_1");
  // `focus` would use the one permission of the click.
  expect(page.focus).not.toHaveBeenCalled();
});

it("answers only after Approve or Deny", async () => {
  const { fetch, openWindow } = await click([], "deny");
  expect(fetch).toHaveBeenCalledWith(
    "/api/bots/alex/approvals/apr_1",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ approved: false }) }),
  );
  expect(openWindow).not.toHaveBeenCalled();
});

it("shows a kind that this version does not know, without buttons (#228)", async () => {
  const handlers = new Map<string, (event: object) => void>();
  const showNotification = vi.fn(async () => undefined);
  const self = {
    addEventListener: (name: string, handler: (event: object) => void) => handlers.set(name, handler),
    registration: { showNotification },
  };
  loadWorker(self, vi.fn());
  const url = "/desk?item=desk_1";
  const payload = { kind: "routine-result", title: "Alex", body: "Finished something.", url, deskItemId: "desk_1" };
  const waits: Promise<unknown>[] = [];
  handlers.get("push")!({ data: { json: () => payload }, waitUntil: (work: Promise<unknown>) => waits.push(work) });
  await Promise.all(waits);
  expect(showNotification).toHaveBeenCalledExactlyOnceWith("Alex", {
    body: "Finished something.",
    icon: "/push-icon.png",
    badge: "/push-badge.png",
    tag: "desk_1",
    data: { url, approval: null },
    actions: [],
  });
});

async function receive(state: string) {
  const handlers = new Map<string, (event: object) => void>();
  const showNotification = vi.fn(async (_title: string, _options: NotificationOptions) => undefined);
  const self = {
    addEventListener: (name: string, handler: (event: object) => void) => handlers.set(name, handler),
    registration: { showNotification },
  };
  const fetch = vi.fn(async () => ({
    ok: state !== "offline",
    json: async () => ({
      type: "approval",
      botId: "bot_1",
      refId: "apr_1",
      state,
      meta: { expiresAt: new Date(Date.now() + 50000).toISOString() },
    }),
  }));
  loadWorker(self, fetch);
  const payload = { kind: "approval-needed", bot: "bot_1", approvalId: "apr_1", url: "/desk", deskItemId: "desk_1" };
  const waits: Promise<unknown>[] = [];
  const waitUntil = (work: Promise<unknown>) => waits.push(work);
  handlers.get("push")!({ data: { json: () => payload }, waitUntil });
  await Promise.all(waits);
  const [title, options] = showNotification.mock.calls[0]!;
  return { title, options, handlers, fetch, waitUntil, waits };
}

it.each(["resolved", "expired", "offline"])("removes actions for %s on delayed delivery", async (state) => {
  const { options } = await receive(state);
  expect(options).toMatchObject({ actions: [], data: { approval: null } });
  expect(options.body).not.toBe("Needs your approval.");
});

it.each(["approve", "deny"])("routes %s by Bot ID after a browser push (#360)", async (action) => {
  const { title, options, handlers, fetch, waitUntil, waits } = await receive("open");
  expect([title, options.body]).toEqual(["Duck Bot", "Needs your approval."]);
  handlers.get("notificationclick")!({ action, notification: { close() {}, data: options.data }, waitUntil });
  await Promise.all(waits);
  expect(fetch).toHaveBeenCalledWith(
    "/api/bots/bot_1/approvals/apr_1?by=id",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ approved: action === "approve" }) }),
  );
});

it("uses local PNG files for the icon and badge of every push", async () => {
  const { options } = await receive("open");
  for (const field of ["icon", "badge"] as const) {
    expect(options[field]).toBe(`/push-${field}.png`);
    const png = readFileSync(new URL(`../public/push-${field}.png`, import.meta.url));
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  }
});
