import { createBox } from "../../lib/rn";

/** Keyboard hints are desktop-only; native keeps the look for galleries. */
const Kbd = createBox(
  "h-5 min-w-5 flex-row items-center justify-center gap-1 rounded-sm bg-muted px-1",
  "font-sans text-xs font-medium text-muted-foreground",
);
const KbdGroup = createBox("flex-row items-center gap-1");

export { Kbd, KbdGroup };
