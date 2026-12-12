/**
 * @duckbot/tokens: typed Duck Bot design tokens (Figma "Duck Bot" variables).
 * Web uses `@duckbot/tokens/theme.css` (Tailwind CSS v4). React Native (Uniwind) and TypeScript
 * read the same values here. `color.dark` is the M8 Theme (Settings > Account > Theme).
 */
import { tokens } from "./tokens.gen";

export { tokens };
export type Tokens = typeof tokens;
export type ColorToken = keyof Tokens["color"]["light"];
export type ThemeMode = keyof Tokens["color"];

/** Text sizes allowed in UI (calm UI rule): 14 body, 12 badges only, 24 page titles and metrics. */
export const TEXT_SIZE = { body: 14, badge: 12, title: 24 } as const;

/** Layout widths from Figma `Dimensions › size`. */
export const LAYOUT = {
  chatColumn: tokens.size.chatColumn,
  panel: tokens.size.panel,
  popover: tokens.size.popover,
  filterMenu: 200,
  mobileContent: tokens.size.mobileContent,
  rail: tokens.size.rail,
  sidebarPanel: tokens.size.sidebarPanel,
  header: tokens.size.header,
} as const;
