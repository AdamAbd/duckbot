import type { useGroupState } from "@duckbot/data";
import {
  Box,
  ErrorCard,
  JumpButton,
  MessageList,
  Spinner,
  Text,
  type MessageListHandle,
  type MessageListItem,
} from "@duckbot/ui";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigation, useSearchUpdater } from "../../navigation";

type History = Omit<ReturnType<typeof useGroupState>["history"], "messages">;

export function SurfaceHistoryList({
  history,
  items,
  label,
  list,
  compact = false,
  header = [],
  target = history.target,
  startAt = "end",
}: {
  history: History;
  items: MessageListItem[];
  label: string;
  list: RefObject<MessageListHandle | null>;
  compact?: boolean;
  header?: MessageListItem[];
  target?: string | undefined;
  startAt?: "start" | "end";
}) {
  const { search } = useNavigation();
  const setSearch = useSearchUpdater();
  const [atEnd, setAtEnd] = useState(true);
  const jumped = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!target) {
      jumped.current = undefined;
      return;
    }
    if (jumped.current === target || ![...header, ...items].some((item) => item.id === target)) return;
    const frame = requestAnimationFrame(() => {
      if (!history.detached && items.at(-1)?.id === target) list.current?.scrollToEnd();
      else list.current?.scrollToItem(target, true);
      jumped.current = target;
    });
    return () => cancelAnimationFrame(frame);
  }, [target, header, items, list, history.detached]);
  const jump = history.detached || (history.paged && !atEnd);
  const start =
    history.paged && !history.hasOlder
      ? [
          {
            id: "history-start",
            node: <Text className="text-center text-xs text-muted-foreground">Start of chat</Text>,
          },
        ]
      : [];
  return (
    <Box className="relative flex min-h-0 flex-1 flex-col">
      {history.failed ? (
        <Box className="mx-auto w-full max-w-chat-column px-4" role="alert">
          <ErrorCard title="Couldn't load messages" description="Check your connection." onRetry={history.retry} />
        </Box>
      ) : history.loading ? (
        <Box
          role="status"
          aria-label="Loading messages"
          className="absolute inset-x-0 top-2 z-10 flex flex-row justify-center"
        >
          <Spinner />
        </Box>
      ) : null}
      <MessageList
        key={history.detached ? history.target : "latest"}
        label={label}
        compact={compact}
        handleRef={list}
        items={[...header, ...start, ...items]}
        headerCount={header.length}
        startAt={history.detached ? "start" : startAt}
        onStartReached={history.hasOlder && !history.failed ? history.older : undefined}
        onEndReached={history.detached && !history.failed ? history.newer : undefined}
        onViewChange={(view) => setAtEnd(view.atEnd)}
        hideScrollButton={jump}
        footer={
          jump ? (
            <JumpButton
              label="Return to latest"
              className="mx-auto self-center"
              onJump={() => {
                history.open(undefined);
                if (search["message"] || search["messageId"]) setSearch({ message: undefined, messageId: undefined });
                requestAnimationFrame(() => list.current?.scrollToEnd());
              }}
            />
          ) : undefined
        }
      />
    </Box>
  );
}
