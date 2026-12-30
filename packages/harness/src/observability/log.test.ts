import { afterEach, expect, it, vi } from "vite-plus/test";
import { errorFields, logEvent } from "./log";

afterEach(() => vi.restoreAllMocks());

it("reports a caught failure with a fresh stack and no fields from the thrown object", () => {
  const sink = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error("chat-sample", { cause: "memory-sample" });
  error.name = "secret-sample";
  error.stack = "at chat-sample (memory-sample.js:1:1)";
  logEvent("error", "api.error", { route: "/api/example", ...errorFields(error) });
  expect(sink).toHaveBeenCalledTimes(1);
  const [line, failure] = sink.mock.calls[0]!;
  expect(JSON.parse(line)).toEqual({ event: "api.error", route: "/api/example", errorName: "Error" });
  expect(failure).toBeInstanceOf(Error);
  expect(failure.stack).toContain("log.test.ts:");
  expect(failure.cause).toBeUndefined();
  expect(failure.stack).not.toContain("-sample");
});
