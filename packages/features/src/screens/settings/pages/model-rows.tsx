import { Box, Button, ListRow } from "@duckbot/ui";
import type { ReactNode } from "react";

/** One provider, Coding Agent, or search result: a round logo, a name, and one line below it. */
export function ProviderRow({
  logo,
  title,
  description,
  broken,
  onOpen,
  actions,
}: {
  logo: ReactNode;
  title: string;
  description: ReactNode;
  /** Shows `Fix` instead of the arrow. Both open the provider. */
  broken?: boolean;
} & ({ onOpen: () => void; actions?: never } | { actions: ReactNode; onOpen?: never })) {
  return (
    <Box
      role="listitem"
      className="border-b border-divider last:border-b-0 md:pb-1 md:last:pb-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:pb-0"
    >
      <ListRow
        className="px-0 md:py-2.5 md:[&_[data-slot=item-title]]:leading-5 md:[&_[data-slot=item-description]]:leading-5"
        media={
          <Box className="flex size-10 flex-row items-center justify-center rounded-full border border-border md:bg-background md:shadow-solid-raised">
            {logo}
          </Box>
        }
        title={title}
        description={description}
        {...(!onOpen
          ? { actions }
          : broken
            ? {
                actions: (
                  <Button variant="outline" size="sm" aria-label={`Fix ${title}`} onClick={onOpen}>
                    Fix
                  </Button>
                ),
              }
            : { chevron: true, onSelect: onOpen })}
      />
    </Box>
  );
}

export const Rows = ({ children }: { children: ReactNode }) => (
  <Box role="list" className="grid grid-cols-1 gap-x-6 md:grid-cols-2 md:gap-y-1">
    {children}
  </Box>
);
