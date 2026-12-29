// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vite-plus/test";
import type { NotificationPickerValue } from "./notification-picker.types";
import { NotificationPicker } from "./notification-picker.web";

afterEach(cleanup);

function Page() {
  const [value, setValue] = useState<NotificationPickerValue>("needs-you");
  return <NotificationPicker label="Tell me about" value={value} onValueChange={setValue} />;
}
const checked = () =>
  screen
    .getAllByRole("radio")
    .filter((r) => r.getAttribute("aria-checked") === "true")
    .map((r) => r.getAttribute("aria-label"));

it("chooses what to hear about from the picture and from its name", () => {
  render(<Page />);
  expect(screen.getByRole("radiogroup", { name: "Tell me about" })).toBeTruthy();
  expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
    "Needs you",
    "Everything",
    "Nothing",
  ]);
  expect(checked()).toEqual(["Needs you"]);
  fireEvent.click(screen.getByText("Everything"));
  expect(checked()).toEqual(["Everything"]);
  fireEvent.click(screen.getByText("Nothing").previousElementSibling!);
  expect(checked()).toEqual(["Nothing"]);
});
