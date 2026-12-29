import { tokens } from "@duckbot/tokens";
import type { ElementType, ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";
import { DuckAvatar } from "../brand/duck-avatar";
import type { NotificationPickerValue } from "./notification-picker.types";

const c = tokens.color.light;
/** Like `ThemePreview`, a picture keeps its colors in a dark app. */
export const PICTURE_INK = c.foreground;

/** The background, then the three circles from large to small. */
const TINT: Record<NotificationPickerValue, readonly [string, string, string, string]> = {
  "needs-you": ["#dce7f1", "#cdddeb", "#bcd1e4", "#a8c3db"],
  everything: ["#f8efd3", "#f4e7bd", "#efdda2", "#e9d084"],
  nothing: ["#f1f1ef", "#e9e9e8", "#e2e2e0", "#d9d9d7"],
};
const CIRCLES = [
  { width: 222, height: 222, right: -84, bottom: -138 },
  { width: 150, height: 150, right: -57, bottom: -87 },
  { width: 84, height: 84, right: -32, bottom: -42 },
] as const;

const DUCKS: Record<NotificationPickerValue, readonly DuckCharacter[]> = {
  "needs-you": ["chief-of-staff"],
  everything: ["chief-of-staff", "research-bot"],
  nothing: [],
};

function Card({ character, Part }: { character: DuckCharacter; Part: ElementType }) {
  const line = { height: 5, borderRadius: 3 } as const;
  return (
    <Part
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        width: "76%",
        height: 40,
        paddingLeft: 8,
        paddingRight: 8,
        borderRadius: 12,
        backgroundColor: c.raised,
      }}
    >
      <DuckAvatar character={character} size={24} />
      <Part style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, gap: 5 }}>
        <Part style={{ ...line, width: "50%", backgroundColor: c.mutedForeground }} />
        <Part style={{ ...line, width: "100%", backgroundColor: c.accent }} />
      </Part>
    </Part>
  );
}

/** The parent sets the size and hides the overflow. `Part` is the empty box of the platform: `span` or `View`. */
export function NotificationPicture({
  value,
  Part,
  moon,
}: {
  value: NotificationPickerValue;
  Part: ElementType;
  moon: ReactNode;
}) {
  const [background, ...circles] = TINT[value];
  return (
    <Part
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        backgroundColor: background,
      }}
    >
      {CIRCLES.map((circle, i) => (
        <Part
          key={circle.width}
          style={{ ...circle, position: "absolute", borderRadius: circle.width / 2, backgroundColor: circles[i] }}
        />
      ))}
      {DUCKS[value].map((character) => (
        <Card key={character} character={character} Part={Part} />
      ))}
      {value === "nothing" ? (
        <Part
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: c.raised,
          }}
        >
          {moon}
        </Part>
      ) : null}
    </Part>
  );
}
