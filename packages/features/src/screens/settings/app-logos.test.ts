import { APPS } from "../../../../domain/src/app-catalog.gen";
import { expect, it } from "vite-plus/test";
import { appLogo } from "./catalog";

it("gives each catalog App its own logo on every Surface", () => {
  const logos = APPS.map(({ toolkit }) => appLogo(toolkit));
  expect(logos).not.toContain(null);
  expect(new Set(logos).size).toBe(APPS.length);
  expect(appLogo("custom-server")).toBeNull();
});
