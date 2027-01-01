// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { AppLogo } from "./app-logo.web";
import { apps } from "../../assets/apps.gen";
import { figmaLogo, loadLogo } from "../../lib/app-logos";

afterEach(cleanup);

it("resolves every App to artwork bundled with Duck Bot", async () => {
  for (const [, name, logo] of apps) {
    expect(figmaLogo(logo) ?? (await loadLogo(logo)), name).toMatch(/^data:image\/(svg\+xml,|png;base64,)/);
  }
});

it("keeps the size and first letter after a local image fails", async () => {
  const { container } = render(<AppLogo app="app-outlook" size={18} />);
  await waitFor(() => expect(container.querySelector("img")).toBeTruthy());
  fireEvent.error(container.querySelector("img")!);
  expect(container.textContent).toBe("O");
  expect(container.querySelector("span")?.style.width).toBe("18px");
  expect(container.querySelector("img")).toBeNull();
});

it("puts white only behind marks that dark mode would hide", async () => {
  const { container } = render(
    <>
      <AppLogo app="gmail" />
      <AppLogo app="notion" />
    </>,
  );
  const [gmail, notion] = container.querySelectorAll("img");
  expect(gmail!.className).not.toContain("bg-white");
  expect(notion!.className).toContain("bg-white");
});
