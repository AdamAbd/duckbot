import { appAccountLabel, type AccountQuestion, type ActionClass } from "@duckbot/domain";
import { AppLogo, Badge, Box, ChatMessage, ListCard, ListRow, PLATFORM, Spinner, Text, ThreadCard } from "@duckbot/ui";
import type { ReactNode } from "react";
import { appLogo } from "../settings/catalog";
import { approvalResult, visibleText } from "./thread-model";

/** What the Bot does with the account. */
const TITLES: Record<ActionClass, string> = {
  read: "Read from",
  write: "Change in",
  send: "Send from",
  execute: "Run in",
  spend: "Spend from",
  destructive: "Delete in",
};

/**
 * `Which account?` (Figma G86, M96). The accounts come from the server, never from Model text. A tap sends the ID of
 * the account. It approves nothing: a send still shows its own Approval card.
 */
export function AccountCard({
  approval,
  question,
  meta,
  expired,
  busy,
  error,
  onChoose,
}: {
  approval: Parameters<typeof approvalResult>[0];
  question: AccountQuestion;
  /** Desk: the header of a Desk card. */
  meta?: ReactNode;
  expired: boolean;
  busy: boolean;
  error: string | null;
  onChoose: (account: string) => void;
}) {
  const web = (PLATFORM as string) === "web";
  const logo = appLogo(question.toolkit);
  const title = (
    <Box className="flex flex-row items-center gap-2">
      {logo ? <AppLogo app={logo} /> : null}
      <Text className="font-medium">{TITLES[approval.actionClass]}</Text>
    </Box>
  );
  if (expired)
    return (
      <ThreadCard
        title={title}
        description={approvalResult({ ...approval, status: "expired" })}
        headerAside={<Badge variant="secondary">Expired</Badge>}
      />
    );
  return (
    <Box className="flex flex-col gap-4">
      {meta ? null : (
        <ChatMessage sender="bot">
          <Text>{approval.summary}</Text>
        </ChatMessage>
      )}
      <ThreadCard framed>
        <Box className="flex flex-col gap-1 px-3 py-2.5">
          {meta}
          {title}
          {meta ? <Text className="text-muted-foreground">{approval.summary}</Text> : null}
        </Box>
        <ListCard
          className={
            web
              ? "bg-raised py-3 shadow-none [&_[data-slot=list-line]]:my-1 [&_[data-slot=list-line]]:mx-3"
              : "py-2 shadow-none"
          }
        >
          {question.accounts.map((account) => {
            const label = visibleText(appAccountLabel(account, question.app));
            // Without a name and an address, the connection is the only difference between two accounts.
            const noName = account.path === "mcp" ? "Through its MCP server" : "Through Composio";
            const address = account.name
              ? account.identity && visibleText(account.identity)
              : !account.identity && noName;
            return (
              <ListRow
                key={account.id}
                className={
                  web
                    ? "px-3 py-1.5 [&_[data-slot=item-title]]:leading-5 [&_[data-slot=item-description]]:leading-5"
                    : "px-3 py-2"
                }
                title={label}
                {...(address ? { description: address } : {})}
                {...(busy ? {} : { chevron: true, onSelect: () => onChoose(account.id) })}
              />
            );
          })}
        </ListCard>
        {busy ? (
          <Box role="status" className="flex flex-row items-center gap-2 p-2">
            <Spinner className="size-4" />
            <Text className="text-muted-foreground">Sending your answer…</Text>
          </Box>
        ) : null}
        {error && !busy ? (
          <Box role="alert" className="p-2">
            <Text className="text-destructive">{error}</Text>
          </Box>
        ) : null}
      </ThreadCard>
    </Box>
  );
}
