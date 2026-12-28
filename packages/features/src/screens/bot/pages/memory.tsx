import { Box, Button, Icon } from "@duckbot/ui";
import { Bookmark, Download, History, RotateCcw, User } from "lucide-react";
import { Cards } from "./parts";

export function MemoryTab({
  onOpen,
}: {
  onOpen: (view: "profile" | "long-term" | "changes" | "activity" | "export") => void;
}) {
  return (
    <Box className="flex flex-col gap-5">
      <Cards
        legend="What it knows"
        items={[
          {
            id: "profile",
            media: <Icon as={User} className="size-4" />,
            title: "About you",
            description: "Facts it always knows",
            chevron: true,
            onSelect: () => onOpen("profile"),
          },
          {
            id: "long-term",
            media: <Icon as={Bookmark} className="size-4" />,
            title: "Long-term memory",
            description: "Things it learned",
            chevron: true,
            onSelect: () => onOpen("long-term"),
          },
          {
            id: "changes",
            media: <Icon as={RotateCcw} className="size-4" />,
            title: "Changes",
            description: "See and undo each change",
            chevron: true,
            onSelect: () => onOpen("changes"),
          },
          {
            id: "activity",
            media: <Icon as={History} className="size-4" />,
            title: "Activity log",
            description: "What it did each day",
            chevron: true,
            onSelect: () => onOpen("activity"),
          },
        ]}
      />
      <Button variant="ghost" className="self-start" onClick={() => onOpen("export")}>
        <Icon as={Download} />
        Export
      </Button>
    </Box>
  );
}
