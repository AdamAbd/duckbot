import type { AppLogoName } from "../../lib/types";

export interface AppLogoProps {
  app: AppLogoName;
  /** Size in px. Figma draws logos at 16. */
  size?: number;
  label?: string;
  className?: string;
}
