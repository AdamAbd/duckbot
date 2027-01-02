import { expect, it } from "vite-plus/test";
import { failureFields } from "./model-failure";

it("keeps the facts of a failure that help to find its cause", () => {
  expect(
    failureFields({ code: "429", errorType: "insufficient_quota", status: 429, requestId: "req_0123456789abcdef" }),
  ).toEqual({ reason: "insufficient_quota", httpStatus: 429, requestId: "req_0123456789abcdef" });
  expect(failureFields({ message: "Connection error." })).toEqual({ reason: "none" });
});

it("never keeps text that a provider selects", () => {
  const key = "sk-live-7f3a9c2e5b1d4068";
  const fields = failureFields({ code: key, errorType: key, requestId: key, message: key, status: key });
  expect(fields).toEqual({ reason: "other" });
});
