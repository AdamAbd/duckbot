import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { tokens, type ColorToken, type ThemeMode } from "./index";

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const MODES = ["light", "dark"] as const;

/** Custom properties of the first block that starts with `head`. Comments hold no braces in these files. */
function block(css: string, head: string): Record<string, string> {
  const start = css.indexOf(`${head} {`);
  if (start < 0) throw new Error(`No ${head} block`);
  const body = css.slice(start, css.indexOf("}", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

const webCss = read("./theme.css");
const nativeCss = read("../../../apps/mobile/src/tokens.gen.css");
const light = block(webCss, ":root");
/** `.dark` is on the same element as `:root`, so a value that it does not set stays. */
const web = { light, dark: { ...light, ...block(webCss, ".dark") } };
const native = { light: block(nativeCss, "@variant light"), dark: block(nativeCss, "@variant dark") };

describe("web and native tokens", () => {
  it.each(MODES)("have the same values in %s", (mode) => {
    const colors = Object.entries(web[mode]).filter(([name]) => !name.startsWith("solid-"));
    const shadows = Object.entries(web[mode]).filter(([name]) => name.startsWith("solid-"));
    expect(shadows).toHaveLength(12);
    expect(native[mode]).toEqual({
      ...Object.fromEntries(colors.map(([name, value]) => [`color-${name}`, value])),
      ...Object.fromEntries(shadows),
    });
    expect(tokens.color[mode]).toEqual(Object.fromEntries(colors.map(([name, value]) => [camel(name), value])));
    expect(tokens.solid[mode]).toEqual(
      Object.fromEntries(shadows.map(([name, value]) => [camel(name.slice("solid-".length)), value])),
    );
  });

  it("set each color in light and dark", () => {
    const colors = (css: Record<string, string>) =>
      Object.keys(css)
        .filter((name) => !name.startsWith("solid-"))
        .sort();
    expect(colors(block(webCss, ".dark"))).toEqual(colors(light));
  });

  it("give each color and solid shadow a utility", () => {
    const theme = block(webCss, "@theme inline");
    const nativeTheme = block(nativeCss, "@theme");
    for (const name of Object.keys(light)) {
      const solid = name.startsWith("solid-");
      expect(theme[solid ? `shadow-${name}` : `color-${name}`]).toBe(`var(--${name})`);
      if (solid) expect(nativeTheme[`shadow-${name}`]).toBe(`var(--${name})`);
    }
  });
});

/** Figma collections `Theme` and `Theme · Dark`, read on 2026-12-27. */
it("has the Solid Layers colors of Figma", () => {
  const pick = (mode: ThemeMode, names: ColorToken[]) => names.map((name) => tokens.color[mode][name]);
  const names: ColorToken[] = [
    "raised",
    "raisedActive",
    "track",
    "divider",
    "subtle",
    "warning",
    "count",
    "countForeground",
    "switchThumb",
    "primaryTop",
    "primaryBorder",
    "tintChiefOfStaff",
    "tintResearchBot",
    "tintCodeBot",
  ];
  expect(pick("light", names).join(" ")).toBe(
    "#ffffff #ffffff #e7e7e4 #14141212 #f6f6f4 #a95005 #363633 #ffffff #ffffff #3b3b39 #121211 #f3ecdf #f5e7de #dfeee6",
  );
  expect(pick("dark", names).join(" ")).toBe(
    "#2a2a28 #3d3d3a #141413 #ffffff14 #232322 #f0a35e #e9e9e7 #1a1a19 #1a1a19 #f6f6f3 #c9c9c4 #332c20 #38291f #1e3128",
  );
});

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
/** WCAG 2.2 relative luminance and contrast ratio. */
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

const TINTS: ColorToken[] = [
  "tintChiefOfStaff",
  "tintResearchBot",
  "tintCodeBot",
  "tintBlue",
  "tintViolet",
  "tintPink",
  "tintCyan",
  "tintYellow",
];

const TEXT_SURFACES: ColorToken[] = ["background", "card", "popover", "raised", "raisedActive", ...TINTS];

function checkText(text: string, surface: string) {
  const ratio = contrast(rgb(text), rgb(surface));
  expect(ratio, `${text} on ${surface} has contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
}

it.each(MODES.flatMap((mode) => TEXT_SURFACES.map((surface) => [mode, surface] as const)))(
  "body text has a contrast of 4.5:1 or more in %s on %s",
  (mode, surface) => {
    const color = tokens.color[mode];
    for (const text of [color.foreground, color.mutedForeground]) checkText(text, color[surface]);
  },
);

it.each(MODES)("keeps the fixed light headline readable on the %s brand panel", (mode) => {
  checkText(tokens.color.light.primaryForeground, tokens.color[mode].brandDuckBlue);
});

it("rejects a low contrast pair and reports both colors", () => {
  expect(() => checkText("#888888", "#ffffff")).toThrow("#888888 on #ffffff");
});

describe("input line", () => {
  const mix = (top: Rgb, bottom: Rgb, alpha: number) => top.map((c, i) => c * alpha + bottom[i]! * (1 - alpha)) as Rgb;
  const SURFACES: ColorToken[] = [
    "background",
    "card",
    "popover",
    "sidebar",
    "muted",
    "accent",
    "secondary",
    "subtle",
    "raised",
    "raisedActive",
    "track",
    ...TINTS,
  ];

  it.each(MODES.flatMap((mode) => SURFACES.map((surface) => [mode, surface] as const)))(
    "has a contrast of 3:1 or more in %s on %s",
    (mode, surface) => {
      const color = tokens.color[mode];
      const under = rgb(color[surface]);
      // A translucent line would look different on each surface.
      expect(color.input).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(rgb(color.input), under)).toBeGreaterThanOrEqual(3);
      // In dark, a field also has a fill of `input-fill` at 30%.
      if (mode === "dark") {
        expect(contrast(rgb(color.input), mix(rgb(color.inputFill), under, 0.3))).toBeGreaterThanOrEqual(3);
      }
    },
  );
});
