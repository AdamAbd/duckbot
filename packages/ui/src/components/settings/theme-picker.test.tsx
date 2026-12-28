// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vite-plus/test";
import type { ThemeValue } from "./theme-picker.types";
import { ThemePicker } from "./theme-picker.web";

afterEach(cleanup);

function Page() {
  const [value, setValue] = useState<ThemeValue>("system");
  return <ThemePicker label="Theme" value={value} onValueChange={setValue} />;
}
const checked = () =>
  screen
    .getAllByRole("radio")
    .filter((r) => r.getAttribute("aria-checked") === "true")
    .map((r) => r.getAttribute("aria-label"));

it("chooses a Theme from the picture and from its name", () => {
  render(<Page />);
  expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["System", "Light", "Dark"]);
  expect(checked()).toEqual(["System"]);
  fireEvent.click(screen.getByText("Dark"));
  expect(checked()).toEqual(["Dark"]);
  fireEvent.click(screen.getByText("Light").previousElementSibling!);
  expect(checked()).toEqual(["Light"]);
});
