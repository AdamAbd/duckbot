import { expect, it } from "vite-plus/test";
import { cn } from "./cn";

it("keeps only the last shadow when one of them is a Solid Layers shadow", () => {
  expect(cn("shadow-xs", "shadow-solid-raised")).toBe("shadow-solid-raised");
  expect(cn("shadow-solid-primary", "shadow-none")).toBe("shadow-none");
  expect(cn("shadow-solid-card", "shadow-solid-menu")).toBe("shadow-solid-menu");
  expect(cn("hover:shadow-md", "hover:shadow-solid-round")).toBe("hover:shadow-solid-round");
});

it("keeps a shadow color beside a Solid Layers shadow", () => {
  expect(cn("shadow-solid-raised", "shadow-primary")).toBe("shadow-solid-raised shadow-primary");
});
