// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { PageContent, PageTarget } from "./app-shell.web";

const scroll = vi.fn();
let resized: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  window.HTMLElement.prototype.scrollIntoView = scroll;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: () => void) {
        resized = run;
      }
      observe() {}
      disconnect() {
        resized = null;
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  scroll.mockClear();
});

const open = () =>
  render(
    <PageContent>
      <PageTarget>Approval</PageTarget>
    </PageContent>,
  );

it("keeps the card in view while the cards above load, with an outline for four seconds", () => {
  const { container } = open();
  expect(scroll).toHaveBeenCalledTimes(1);
  resized?.();
  expect(scroll).toHaveBeenCalledTimes(2);
  act(() => void vi.advanceTimersByTime(3999));
  expect(container.querySelector(".ring-2")).toBeTruthy();
  act(() => void vi.advanceTimersByTime(1));
  expect(container.querySelector(".ring-2")).toBeNull();
  expect(resized).toBeNull();
});

it("does not move the page again after the User moves it", () => {
  open();
  fireEvent.wheel(window);
  expect(resized).toBeNull();
  expect(scroll).toHaveBeenCalledTimes(1);
});
