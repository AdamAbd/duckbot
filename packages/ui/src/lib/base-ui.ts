import type { ReactNode } from "react";

/** The props of a Base UI part with a plain `className`. Base UI also permits a function, which `cn` cannot read. */
export type Styled<Props> = Omit<Props, "className"> & { className?: string | undefined };

/** The props of a Base UI root. Base UI also permits a function as `children`, which no component here uses. */
export type Root<Props> = Omit<Props, "children"> & { children?: ReactNode };

/** Near the edge of the window, a layer moves along its control. Base UI turns it to the other end by default. */
export const COLLISION = { side: "flip", align: "shift", fallbackAxisSide: "none" } as const;
