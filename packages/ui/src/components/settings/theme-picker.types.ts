export type ThemeValue = "system" | "light" | "dark";

/** The order of the design. */
export const THEME_OPTIONS: ReadonlyArray<{ value: ThemeValue; label: string }> = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Three pictures of the app (Figma `Feature / Settings / Theme Card`). */
export interface ThemePickerProps {
  /** Accessible name of the group. */
  label: string;
  value: ThemeValue;
  onValueChange: (value: ThemeValue) => void;
}
