import { Box, Button, ListRow } from "@duckbot/ui";
import type { ReactNode } from "react";

/** One provider, Coding Agent, or search result: a round logo, a name, and one line below it. */
export function ProviderRow({
  logo,
  title,
  description,
  broken,
  onOpen,
}: {
  logo: ReactNode;
  title: string;
  description: ReactNode;
  /** Shows `Fix` instead of the arrow. Both open the provider. */
  broken?: boolean;
  onOpen: () => void;
}) {
  return (
    <Box role="listitem" className="border-b border-divider last:border-b-0">
      <ListRow
        className="px-0"
        media={
          <Box className="flex size-10 flex-row items-center justify-center rounded-full border border-border">
            {logo}
          </Box>
        }
        title={title}
        description={description}
        {...(broken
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
  <Box role="list" className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
    {children}
  </Box>
);
