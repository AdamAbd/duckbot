// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

const scrollTo = vi.fn();
const content = {};
let layout: (() => void) | undefined;
let top = 0;

vi.mock("react-native", async () => {
  const React = await import("react");
  const hosts = await import("../../test/rn-mock.native");
  type Props = { children: React.ReactNode; ref?: React.Ref<unknown>; onLayout?: () => void; className?: string };
  return {
    ...hosts,
    ScrollView({ ref, children }: Props) {
      React.useImperativeHandle(ref, () => ({ scrollTo, getInnerViewRef: () => content }));
      return <div>{children}</div>;
    },
    View({ ref, children, onLayout, className }: Props) {
      React.useImperativeHandle(ref, () => ({
        measureLayout: (ancestor: unknown, success: (x: number, y: number) => void) => {
          expect(ancestor).toBe(content);
          success(0, top);
        },
      }));
      if (onLayout) layout = onLayout;
      return <div className={className}>{children}</div>;
    },
  };
});
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { PageContent, PageTarget } = await import("./app-shell.native");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  scrollTo.mockClear();
  layout = undefined;
});

it("reveals a late card once and clears its outline without moving the reader", () => {
  vi.useFakeTimers();
  const view = render(<PageContent>Loading</PageContent>);
  expect(scrollTo).not.toHaveBeenCalled();
  top = 946;
  view.rerender(
    <PageContent>
      <PageTarget key="a">Approval</PageTarget>
    </PageContent>,
  );
  act(() => layout?.());
  expect(scrollTo).toHaveBeenCalledWith({ y: 930, animated: false });
  expect(view.container.querySelector(".border-ring")).toBeTruthy();
  act(() => layout?.());
  act(() => {
    vi.advanceTimersByTime(4000);
  });
  expect(view.container.querySelector(".border-ring")).toBeNull();
  expect(scrollTo).toHaveBeenCalledTimes(1);
  top = 12;
  view.rerender(
    <PageContent>
      <PageTarget key="b">Secret Request</PageTarget>
    </PageContent>,
  );
  act(() => layout?.());
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false });
  expect(view.container.querySelector(".border-ring")).toBeTruthy();
});
