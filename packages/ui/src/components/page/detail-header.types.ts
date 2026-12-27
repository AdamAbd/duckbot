import type { ReactNode } from "react";
import type { AppLogoName } from "../../lib/types";

/** Round raised tile with a logo (Figma `Logo Tile`). */
export interface LogoTileProps {
  /** Without a logo, the tile shows `children`, or the first letter of `name`. */
  app?: AppLogoName | null;
  name: string;
  /** Size in px. The logo has half of it. Default 60. Use 56 on phones. */
  size?: number;
  /** An icon in place of a logo. */
  children?: ReactNode;
  className?: string;
}

/** Top of a details page: a logo, the name, and one line (Figma `Detail Header`). */
export interface DetailHeaderProps {
  title: string;
  description?: ReactNode;
  /** A `LogoTile` or an avatar. */
  media?: ReactNode;
  /** One control at the end, for example a `…` menu. */
  action?: ReactNode;
  /** `stacked` puts the name below the logo, for a narrow page. Default `row`. */
  layout?: "row" | "stacked";
  className?: string;
}
