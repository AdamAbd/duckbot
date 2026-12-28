import { tokens } from "@duckbot/tokens";
import { DuckAvatar } from "../brand/duck-avatar";
import { Box } from "../ui/box";
import type { ThemeValue } from "./theme-picker.types";

const fill = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
const LINES = [
  ["12%", "13%"],
  ["23%", "9.5%"],
  ["34.5%", "13%"],
  ["46%", "9.5%"],
] as const;

/** A small picture of the app. Its colors are fixed: the picture `Light` stays light in a dark app. */
function AppPicture({ theme }: { theme: "light" | "dark" }) {
  const c = tokens.color[theme];
  const bar = { position: "absolute", height: "4.5%", borderRadius: 3, backgroundColor: c.inputFill } as const;
  return (
    <Box style={{ ...fill, backgroundColor: theme === "light" ? c.accent : c.background }}>
      {LINES.map(([top, width]) => (
        <Box key={top} style={{ ...bar, left: "5.5%", top, width }} />
      ))}
      <Box
        style={{
          position: "absolute",
          top: "5.5%",
          right: "4%",
          bottom: "5.5%",
          left: "24%",
          borderRadius: 8,
          backgroundColor: c.raised,
        }}
      >
        <Box
          style={{
            position: "absolute",
            top: "9%",
            right: "7.5%",
            width: "38%",
            height: "13.5%",
            borderRadius: 7,
            backgroundColor: c.primary,
          }}
        />
        <Box style={{ position: "absolute", top: "29%", left: "6%" }}>
          <DuckAvatar character="chief-of-staff" size={16} />
        </Box>
        <Box style={{ ...bar, top: "32.5%", left: "29%", width: "46%" }} />
        <Box style={{ ...bar, top: "42.5%", left: "29%", width: "32%" }} />
        <Box
          style={{
            position: "absolute",
            right: "7.5%",
            bottom: "8.5%",
            left: "7.5%",
            height: "14.5%",
            borderRadius: 8,
            backgroundColor: theme === "light" ? c.muted : c.accent,
          }}
        />
      </Box>
    </Box>
  );
}

/** The parent sets the size and hides the overflow. */
export function ThemePreview({ value }: { value: ThemeValue }) {
  if (value !== "system") return <AppPicture theme={value} />;
  return (
    <>
      <AppPicture theme="light" />
      <Box style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: "50%", overflow: "hidden" }}>
        <Box style={{ position: "absolute", top: 0, bottom: 0, left: "-100%", width: "200%" }}>
          <AppPicture theme="dark" />
        </Box>
      </Box>
    </>
  );
}
