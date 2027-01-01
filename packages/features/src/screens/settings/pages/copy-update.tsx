import { usePlatform, useCopyUpdate, type RouteResponse } from "@duckbot/data";
import { appName, type Bot } from "@duckbot/domain";
import { ActionDialog, Box, Button, DuckAvatar, Icon, ListCard, ListRow, Text, toast } from "@duckbot/ui";
import { BookOpen, ChevronRight, Clock, Pencil, Plug } from "lucide-react";
import { useState } from "react";
import { botCharacter } from "../../bots/contacts";

export function CopyRow({ bot, open }: { bot: Bot; open: () => void }) {
  const { kind } = usePlatform();
  const { preview, accept } = useCopyUpdate(bot.slug, bot.id);
  const [review, setReview] = useState<RouteResponse<"copyUpdate">>(null);
  const [expanded, setExpanded] = useState(false);
  const changes = review
    ? Number(review.instructions !== null) +
      review.skills.length +
      review.apps.length +
      review.routines.length +
      review.removed.length
    : 0;
  function close() {
    setReview(null);
    setExpanded(false);
    accept.reset();
  }
  return (
    <>
      <Box className="flex flex-row items-center">
        <ListRow
          className="min-w-0 flex-1"
          media={<DuckAvatar character={botCharacter(bot)} size={kind === "mobile" ? 36 : 40} />}
          title={bot.name}
          description={bot.makerName ? "Made by " + bot.makerName : "Shared Bot"}
          onSelect={open}
          chevron={!preview.data}
        />
        {preview.data ? (
          <Button
            variant="ghost"
            className="mr-3 gap-2 font-normal text-muted-foreground"
            size="sm"
            onClick={() => setReview(preview.data ?? null)}
          >
            {kind === "mobile" ? <Text className="text-sm font-normal text-muted-foreground">Update</Text> : "Update "}
            <Icon as={ChevronRight} className="size-4" />
          </Button>
        ) : null}
      </Box>
      {review ? (
        <ActionDialog
          wide
          open
          onOpenChange={(next) => {
            if (!next) close();
          }}
          title={"Update " + bot.name + "?"}
          description={
            bot.makerName && !bot.readyId
              ? `${bot.makerName.split(/\s+/)[0]} changed ${changes} ${changes === 1 ? "thing" : "things"}. Your chats and Memory stay.`
              : "Your chats, Memory and Policy stay the same."
          }
          error={accept.isError ? "Could not update. Close this window and check for changes again." : undefined}
          primaryAction={{
            label: "Update",
            loading: accept.isPending,
            loadingLabel: "Updating…",
            disabled: accept.isError,
            onAction: () =>
              accept.mutate(review, {
                onSuccess: () => {
                  close();
                  toast.success("Bot updated");
                },
              }),
          }}
          secondaryAction={{ label: "Not now", disabled: accept.isPending, onAction: close }}
        >
          {review.changes ? (
            <Text className="block whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{review.changes}</Text>
          ) : null}
          <ListCard>
            {review.instructions !== null ? (
              <Box>
                <ListRow
                  media={<Icon as={Pencil} className="size-4" />}
                  title="New instructions"
                  description={
                    review.edited
                      ? kind !== "desktop"
                        ? "Your own edits are replaced"
                        : "Your own edits will be replaced."
                      : "Read the new instructions."
                  }
                  onSelect={() => setExpanded(!expanded)}
                  chevron
                />
                {expanded ? (
                  <Text className="block whitespace-pre-wrap px-3.5 pb-3 text-sm [overflow-wrap:anywhere]">
                    {review.instructions || "The maker removed the instructions."}
                  </Text>
                ) : null}
              </Box>
            ) : null}
            {review.skills.map((skill) => (
              <ListRow
                key={skill.slug}
                media={<Icon as={BookOpen} className="size-4" />}
                title={"Skill: " + skill.name}
                description="Off until you review the Action Classes."
              />
            ))}
            {review.routines.map((routine, index) => (
              <ListRow
                key={index}
                media={<Icon as={Clock} className="size-4" />}
                title={"New Routine: " + routine.title}
                description="Off until you turn it on."
              />
            ))}
            {review.apps.map((app) => (
              <ListRow
                key={app}
                media={<Icon as={Plug} className="size-4" />}
                title={"New App: " + appName(app)}
                description="Off until you give permission."
              />
            ))}
            {review.removed.map((name, index) => (
              <ListRow key={index} title={name} description="Removed from the shared version. Your settings stay." />
            ))}
          </ListCard>
        </ActionDialog>
      ) : null}
    </>
  );
}
