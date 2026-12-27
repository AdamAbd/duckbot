// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vite-plus/test";
import { browserStorage } from "./browser-storage";

afterEach(() => window.localStorage.clear());

it("deletes the key for an empty value", () => {
  browserStorage.set("duckbot.draft.a", "text");
  expect(browserStorage.keys()).toEqual(["duckbot.draft.a"]);
  browserStorage.set("duckbot.draft.a", "");
  expect(browserStorage.keys()).toEqual([]);
  expect(browserStorage.get("duckbot.draft.a")).toBeNull();
});

it("reports a change from another tab and a return from the back/forward cache", () => {
  const listener = vi.fn();
  const stop = browserStorage.onChange!(listener);
  window.dispatchEvent(new StorageEvent("storage", { key: "duckbot.draft.a" }));
  expect(listener).toHaveBeenCalledTimes(1);
  const pageShow = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted });
  window.dispatchEvent(pageShow(false));
  expect(listener).toHaveBeenCalledTimes(1);
  window.dispatchEvent(pageShow(true));
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
  window.dispatchEvent(new StorageEvent("storage"));
  window.dispatchEvent(pageShow(true));
  expect(listener).toHaveBeenCalledTimes(2);
});
