import { API, ApiError, useApiClient, type GenUiFormResult } from "@duckbot/data";
import {
  ChatMessage,
  GenUi,
  splitGenUi,
  toast,
  type GenUiFormPayload,
  type MessageAction,
  type MessageReaction,
} from "@duckbot/ui";
import { useCallback, type ReactNode } from "react";

/**
 * Submit an OpenUI form: the server validates it with Zod (`POST /api/genui/forms`) and returns
 * the values and one message line. Only that server-checked line reaches the chat.
 */
export function useGenUiFormSubmit(send: (text: string) => void) {
  const api = useApiClient();
  return useCallback(
    async (payload: GenUiFormPayload) => {
      try {
        const res = await api.raw(API.submitGenUiForm.path, { method: "POST", body: JSON.stringify(payload) });
        if (!res.ok) throw new ApiError(res.status, "bad_request", "Invalid form");
        const result: GenUiFormResult = API.submitGenUiForm.response.parse(await res.json());
        send(result.message);
      } catch {
        toast.error("Check the form and try again.");
      }
    },
    [api, send],
  );
}

/**
 * A Bot text that may carry one ```openui block: text before it, the Generative UI card, text
 * after it. Approval cards never come from here (they render from the server ApprovalStore).
 */
export function BotTextWithGenUi({
  text,
  streaming,
  pastTurn,
  onReply,
  onSubmitForm,
  actions,
  reactions,
}: {
  text: string;
  streaming?: boolean;
  pastTurn?: boolean;
  onReply: (text: string) => void;
  onSubmitForm: (payload: GenUiFormPayload) => void;
  actions?: readonly MessageAction[];
  /** Below the last text of the message. */
  reactions?: readonly MessageReaction[];
}): ReactNode {
  const parts = splitGenUi(text);
  if (parts.source === null)
    return <ChatMessage sender="bot" text={text} streaming={streaming} actions={actions} reactions={reactions} />;
  return (
    <>
      {parts.before ? (
        <ChatMessage
          sender="bot"
          text={parts.before}
          actions={actions}
          reactions={parts.after ? undefined : reactions}
        />
      ) : null}
      <GenUi
        source={parts.source}
        pastTurn={pastTurn}
        streaming={Boolean(streaming) || !parts.closed}
        onReply={onReply}
        onSubmitForm={onSubmitForm}
      />
      {parts.after ? (
        <ChatMessage sender="bot" text={parts.after} streaming={streaming} actions={actions} reactions={reactions} />
      ) : null}
    </>
  );
}
