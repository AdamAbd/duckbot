import { describe, expect, it } from "vite-plus/test";
import { PLATFORM } from "./index";

describe("platform files", () => {
  it("resolves the .web variant on web", () => {
    expect(PLATFORM).toBe("web");
  });
});
