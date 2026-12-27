// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Fields } from "../../../gallery/fields";
import { Command, CommandInput } from "./command.web";
import { QuestionnaireInput, Questionnaire, QuestionnaireItem } from "./questionnaire.web";

vi.mock("../../../src/index", async () => {
  const files = import.meta.glob("./*.web.tsx");
  const names = ["button", "checkbox", "combobox", "field", "input", "input-group", "native-select"];
  names.push("radio-group", "select", "switch", "tabs", "textarea", "toggle", "toggle-group");
  const modules = await Promise.all(names.map((name) => files[`./${name}.web.tsx`]!() as Promise<object>));
  return Object.assign({}, ...modules) as object;
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const classes = (el: Element) => el.className.split(/\s+/);

describe("fields and choices", () => {
  it("have the class that shows a solid outline with forced colors and increased contrast", () => {
    const { container } = render(<Fields />);
    const controls = [...container.querySelectorAll("button, input, textarea, select")].filter(
      (el) => el.getAttribute("aria-hidden") !== "true",
    );
    expect(controls.length).toBeGreaterThan(60);
    const without = controls.filter((el) => !el.matches(".focus-line") && !el.closest(".focus-line-within"));
    expect(without.map((el) => el.outerHTML.slice(0, 120))).toEqual([]);
  });

  it("are 40 px high, and use the input line on the card fill", () => {
    const { container } = render(<Fields />);
    for (const slot of ["input", "input-group"]) {
      const field = container.querySelector(`[data-slot="${slot}"]`)!;
      expect(classes(field)).toEqual(expect.arrayContaining(["h-10", "border-input", "bg-card"]));
    }
  });

  it("use the input line in Command and Questionnaire", () => {
    const { container } = render(
      <>
        <Command>
          <CommandInput />
        </Command>
        <Questionnaire>
          <QuestionnaireItem name="a">
            <QuestionnaireInput />
          </QuestionnaireItem>
        </Questionnaire>
      </>,
    );
    for (const slot of ["input-group", "questionnaire-input"]) {
      const field = container.querySelector(`[data-slot="${slot}"]`)!;
      expect(classes(field).filter((c) => /^border-(?!0)/.test(c))).toEqual(["border-input"]);
    }
  });

  it("show the active tab in white on a grey track, and an active filter in grey", () => {
    const { container, getAllByRole } = render(<Fields />);
    expect(classes(container.querySelector('[data-slot="tabs-list"]')!)).toContain("bg-track");
    const group = container.querySelector('[data-slot="toggle-group"][data-variant="track"]')!;
    expect(classes(group)).toEqual(expect.arrayContaining(["bg-track", "h-8"]));
    expect(classes(group.firstElementChild!)).toEqual(
      expect.arrayContaining(["h-full", "data-[state=on]:bg-raised-active"]),
    );
    const filter = getAllByRole("button", { name: "Active filter" })[0]!;
    expect(classes(filter)).toEqual(expect.arrayContaining(["bg-raised", "aria-pressed:bg-accent"]));
  });
});
