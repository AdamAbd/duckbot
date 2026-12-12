// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { DuckAvatar } from "./duck-avatar";
import { DUCK_MOTION, DUCK_STATES, duckStateFor } from "./duck-avatar.types";

afterEach(cleanup);

describe("M8 animated duckvatar", () => {
  it("has six states, idle is still", () => {
    expect(DUCK_STATES).toEqual(["idle", "thinking", "working", "waiting", "blocked", "done"]);
    expect(DUCK_MOTION.idle.kind).toBe("none");
  });

  it("renders each state with its motion class (web)", () => {
    for (const state of DUCK_STATES) {
      const { container, unmount } = render(<DuckAvatar character="chief-of-staff" size={36} state={state} />);
      const img = container.querySelector("img")!;
      expect(img.dataset["state"]).toBe(state);
      const kind = DUCK_MOTION[state].kind;
      if (kind === "none") expect(img.className).not.toMatch(/duck-/);
      else expect(img.className).toContain(`duck-${kind}`);
      unmount();
    }
  });

  it("maps a live turn to a state", () => {
    expect(duckStateFor({ status: "working" })).toBe("thinking");
    expect(duckStateFor({ status: "working", step: "Checking Gmail" })).toBe("working");
    expect(duckStateFor({ status: "waiting" })).toBe("waiting");
    expect(duckStateFor({ status: "failed" })).toBe("blocked");
    expect(duckStateFor({ status: "done" })).toBe("done");
    expect(duckStateFor({ status: null })).toBe("idle");
    expect(duckStateFor({ status: "working", paused: true })).toBe("blocked");
  });
});
