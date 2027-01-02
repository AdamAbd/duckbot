import { Box, ListCard, Skeleton } from "@duckbot/ui";

export function SettingsSkeleton({ sections }: { sections: { id: string; rows: 1 | 2 | 3 }[] }) {
  return (
    <>
      {sections.map((section) => (
        <Box key={section.id} className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-30 rounded-md bg-track" />
          <ListCard>
            {[1, 2, 3].slice(0, section.rows).map((j) => (
              <Box key={j} className="flex flex-row items-center gap-3 px-3.5 py-4">
                <Skeleton className="size-8 rounded-full bg-track" />
                <Box className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-35 rounded-md bg-track" />
                  <Skeleton className="h-3 w-55 max-w-full rounded-md bg-track" />
                </Box>
              </Box>
            ))}
          </ListCard>
        </Box>
      ))}
    </>
  );
}
