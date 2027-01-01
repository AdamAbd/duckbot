import { usePlatform } from "@duckbot/data";
import { useState } from "react";
import { Bot, Plus, Upload } from "lucide-react";
import {
  ActionDialog,
  AppLogo,
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Text,
  useIsMobile,
} from "@duckbot/ui";

const choices = [
  {
    page: "skill",
    title: "From GitHub",
    note: "Paste a link to your repository",
    icon: <AppLogo app="github" size={16} label="GitHub" />,
  },
  {
    page: "upload",
    title: "Upload files",
    note: "A folder or a .zip file",
    icon: <Icon as={Upload} className="size-4" />,
  },
  {
    page: "make",
    title: "Make with a Bot",
    note: "Describe the task in a chat",
    icon: <Icon as={Bot} className="size-4" />,
  },
] as const;

export type SkillSourcePage = (typeof choices)[number]["page"];

export function AddSkillMenu({ onSelect }: { onSelect: (page: SkillSourcePage) => void }) {
  const narrow = useIsMobile();
  const platform = usePlatform().kind;
  const mobile = platform === "mobile";
  const [open, setOpen] = useState(false);
  const trigger = (
    <Button
      variant="outline"
      size="icon"
      className={platform === "web" ? "size-11 rounded-full md:size-10" : "size-11 rounded-full md:size-8"}
      aria-label="Add a Skill"
      onClick={narrow ? () => setOpen(true) : undefined}
    >
      <Icon as={Plus} className="size-5 md:size-4" />
    </Button>
  );
  const items = choices.map(({ page, title, note, icon }) => {
    const content = (
      <>
        {icon}
        <Box className="flex min-w-0 flex-1 flex-col items-start">
          <Text className="text-sm font-medium">{title}</Text>
          <Text className="text-sm font-normal text-muted-foreground">
            {mobile && page === "upload" ? "A .zip file" : note}
          </Text>
        </Box>
      </>
    );
    const choose = () => {
      setOpen(false);
      onSelect(page);
    };
    return narrow ? (
      <Button
        key={page}
        variant="ghost"
        className="h-auto min-h-16 justify-start gap-3 px-0 py-3 text-left whitespace-normal"
        onClick={choose}
      >
        {content}
      </Button>
    ) : (
      <DropdownMenuItem key={page} className="gap-3 rounded-lg px-2.5 py-2" onSelect={choose}>
        {content}
      </DropdownMenuItem>
    );
  });
  return narrow ? (
    <>
      {trigger}
      <ActionDialog open={open} onOpenChange={setOpen} title="Add a Skill">
        <Box className="flex flex-col px-1">{items}</Box>
      </ActionDialog>
    </>
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="end" sideOffset={8} className="w-70 rounded-2xl! p-1.5">
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
