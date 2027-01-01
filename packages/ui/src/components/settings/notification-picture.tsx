import { NOTIFICATION_TINT, tokens } from "@duckbot/tokens";
import type { ElementType, ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";
import { DuckAvatar } from "../brand/duck-avatar";
import type { NotificationPickerValue } from "./notification-picker.types";

const c = tokens.color.light;
/** Like `ThemePreview`, a picture keeps its colors in a dark app. */
export const PICTURE_INK = c.foreground;

/** On web, a box without a position is behind the circles. */
const IN_FRONT = { position: "relative" } as const;
const CIRCLES = [
  { width: 222, height: 222, right: -84, bottom: -138 },
  { width: 150, height: 150, right: -57, bottom: -87 },
  { width: 84, height: 84, right: -32, bottom: -42 },
] as const;

// M9 uses smaller circles inside the 104 dp phone preview.
const PHONE_CIRCLES = [
  { width: 131, height: 131, right: -50, bottom: -67 },
  { width: 89, height: 89, right: -34, bottom: -38 },
  { width: 50, height: 50, right: -19, bottom: -11 },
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
        ...IN_FRONT,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        width: Part === "span" ? "76%" : "81%",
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
  const [background, ...circles] = NOTIFICATION_TINT[value];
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
      {(Part === "span" ? CIRCLES : PHONE_CIRCLES).map((circle, i) => (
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
            ...IN_FRONT,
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
