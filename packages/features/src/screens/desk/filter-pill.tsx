import type { Bot } from "@duckbot/domain";
import { Button, DuckAvatar, Icon } from "@duckbot/ui";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { characterOf } from "./shared";

/** An active filter. A Bot that does not exist shows its slug, so the User can always remove it. */
export function FilterPill({
  name,
  bot,
  icon,
  onRemove,
}: {
  name: string;
  bot?: Bot | undefined;
  icon?: ReactNode;
  onRemove: () => void;
}) {
  return (
    <Button variant="outline" aria-label={`Remove filter: ${name}`} onClick={onRemove}>
      {bot ? <DuckAvatar character={characterOf(bot)} size={16} /> : icon}
      {name}
      <Icon as={X} />
    </Button>
  );
}
