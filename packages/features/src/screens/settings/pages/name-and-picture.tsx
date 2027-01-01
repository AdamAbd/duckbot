import {
  ApiError,
  PickPermissionError,
  usePlatform,
  useSetAccountPicture,
  useUpdateMe,
  type PickedChatFile,
} from "@duckbot/data";
import {
  ACCOUNT_PICTURE_SIZE_TEXT,
  ACCOUNT_PICTURE_TYPES,
  ACCOUNT_PICTURE_TYPE_TEXT,
  MAX_ACCOUNT_PICTURE_BYTES,
  UpdateAccountInput,
} from "@duckbot/domain";
import { PictureField, toast } from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { initials } from "../../../app/initials";
import { useBlobUrl } from "../../chat/file-content";
import { TextField, errorMessage } from "../parts";
import { FormDialog } from "../unsaved";

const NameSchema = z.object({ name: z.string().trim().pipe(UpdateAccountInput.shape.name.unwrap()) });

/** Why this file cannot be the picture. The server examines the bytes again. */
function refusal({ size, type }: Pick<PickedChatFile, "size" | "type">): string | null {
  // Some phones give no type. Then only the server decides.
  if (type && !ACCOUNT_PICTURE_TYPES.some((t) => t === type)) return ACCOUNT_PICTURE_TYPE_TEXT;
  return size > MAX_ACCOUNT_PICTURE_BYTES ? ACCOUNT_PICTURE_SIZE_TEXT : null;
}

const isRefusal = (error: unknown) => error instanceof ApiError && error.status === 400;

/** `undefined`: no change. `null`: remove the picture. */
type Draft = Blob | null | undefined;

/** Settings → Account → the pencil. Nothing changes before `Save`. */
export function NameAndPictureDialog({
  name,
  picture,
  hasPicture,
  onClose,
}: {
  name: string;
  /** The address of the saved picture, after it loaded. */
  picture: string | undefined;
  hasPicture: boolean;
  onClose: () => void;
}) {
  const update = useUpdateMe();
  const save = useSetAccountPicture();
  const { pickChatFiles } = usePlatform();
  const [draft, setDraft] = useState<Draft>();
  const [problem, setProblem] = useState<string | null>(null);
  const draftUrl = useBlobUrl(draft ?? undefined);
  // Back can close the dialog during a save.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const form = useForm({
    defaultValues: { name },
    validators: { onChange: NameSchema },
    onSubmit: async ({ value }) => {
      setProblem(null);
      if (draft === undefined) save.reset();
      if (draft !== undefined) {
        try {
          await save.mutateAsync(draft);
        } catch (error) {
          // The server refused this file, so a new try cannot help. The saved picture shows again.
          if (isRefusal(error)) setDraft(undefined);
          throw error;
        }
        // If the name fails now, the next try does not send the picture again.
        setDraft(undefined);
      }
      const next = value.name.trim();
      if (next !== name) await update.mutateAsync({ name: next });
      // The User can be on a different page now.
      if (open.current) onClose();
    },
  });
  const submit = () => {
    if (form.state.isSubmitting) return;
    form.handleSubmit().catch(() => {
      // The dialog shows the error of the mutation. Without the dialog, the User must know it too.
      if (!open.current) toast.error("Could not save your name and picture. Try again.");
    });
  };
  const change = (next: Draft, reason: string | null = null) => {
    save.reset();
    setProblem(reason);
    // A file that Duck Bot cannot use changes nothing.
    if (!reason) setDraft(next);
  };
  const choose = async () => {
    try {
      const [file] = (await pickChatFiles?.("photos")) ?? [];
      if (!file?.previewUri) return;
      const reason = refusal(file);
      change(reason ? undefined : await (await fetch(file.previewUri)).blob(), reason);
    } catch (error) {
      change(
        undefined,
        error instanceof PickPermissionError ? "Photo access is off." : "Couldn't open this picture. Try again.",
      );
    }
  };
  const canRemove = draft === undefined ? hasPicture : draft !== null;
  const error = save.error ?? update.error;
  return (
    <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting, s.values.name !== name] as const}>
      {([canSubmit, submitting, changed]) => (
        <FormDialog
          wide
          unsaved={changed || draft !== undefined}
          onClose={onClose}
          title="Name and picture"
          error={problem ?? (error && !submitting ? errorMessage(error) : null)}
          primaryAction={{
            label: save.error && draft !== undefined ? "Try again" : "Save",
            disabled: !canSubmit,
            loading: submitting,
            loadingLabel: "Saving…",
            onAction: submit,
          }}
        >
          <PictureField
            picture={draft === undefined ? picture : draftUrl}
            initials={initials(name)}
            disabled={submitting}
            onFile={(file) => change(file, refusal(file))}
            onChoose={() => void choose()}
            onRemove={canRemove ? () => change(hasPicture ? null : undefined) : undefined}
          />
          <form.Field name="name">
            {(field) => (
              <TextField
                id={field.name}
                label="Name"
                hint="Your Bots call you by this name."
                autoFocus
                value={field.state.value}
                error={
                  field.state.meta.errors.length === 0
                    ? null
                    : field.state.value.trim()
                      ? "Use 120 characters or fewer."
                      : "Enter your name."
                }
                onChange={field.handleChange}
                onEnter={submit}
                onBlur={field.handleBlur}
              />
            )}
          </form.Field>
        </FormDialog>
      )}
    </form.Subscribe>
  );
}
