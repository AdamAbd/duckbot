import { BRAND_SRC } from "../../assets/brand.gen";
import type { DuckCharacter } from "../../lib/types";

const NAME = {
  "chief-of-staff": "Chief-of-Staff",
  "code-bot": "Code-Bot",
  "research-bot": "Research-Bot",
} as const satisfies Record<DuckCharacter, string>;

export function duckAvatarSrc(character: DuckCharacter, size: number): string {
  const crop = size <= 20 ? 16 : 48;
  return BRAND_SRC[`Shell-Duck-Avatar-Bot-${NAME[character]}-Size-${crop}`];
}
