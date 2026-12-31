import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty.native";
import type { InlineEmptyProps } from "./inline-empty.types";

export function InlineEmpty({ title, description, icon, tile = false, children, className }: InlineEmptyProps) {
  return (
    <Empty className={className}>
      <EmptyHeader>
        {icon ? <EmptyMedia variant={tile === "muted" ? "icon" : tile ? "tile" : "default"}>{icon}</EmptyMedia> : null}
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {children}
    </Empty>
  );
}
