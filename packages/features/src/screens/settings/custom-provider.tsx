import { useCustomProvider, useUpdateVendor } from "@duckbot/data";
import {
  addressHost,
  CustomModelId,
  type CustomProviderField,
  type CustomProviderId,
  CustomProviderName,
  customModelRef,
  Effort,
  EFFORT_LABELS,
  type VendorEntry,
  withOwnModel,
} from "@duckbot/domain";
import { Field, FieldDescription, FieldLabel, PLATFORM, Text, ToggleGroup, ToggleGroupItem } from "@duckbot/ui";
import { useEffect, useEffectEvent, useState } from "react";
import { errorMessage, MaskedField, TextField, useMaskedValue } from "./parts";
import { FormDialog } from "./unsaved";

/**
 * Adds a custom provider, or changes one (Figma 10.10 G48 and M43). The server tests the connection first. After a
 * failed test the text and the key stay, and the error is below its field.
 */
export function ConnectDialog({
  entry,
  only,
  onClose,
  onSaved,
}: {
  /** Absent: a new provider. */
  entry?: VendorEntry & { provider: CustomProviderId };
  /** Change the key only. */
  only?: "key";
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const provider = useCustomProvider(entry?.provider);
  const masked = useMaskedValue();
  const [name, setName] = useState(entry?.label ?? "");
  const [address, setAddress] = useState(entry?.baseUrl ?? "");
  const [problem, setProblem] = useState<{ field: CustomProviderField | null; message: string } | null>(null);
  // The User left the page in another way, for example with Back.
  const cancel = useEffectEvent(() => provider.cancel());
  useEffect(() => () => cancel(), []);
  // After the next render, the form has no change to lose, so it does not ask before the page closes.
  const [saved, setSaved] = useState<string | null>(null);
  const done = useEffectEvent(onSaved);
  useEffect(() => {
    if (saved) done(saved);
  }, [saved]);

  const host = addressHost(address);
  const moved = Boolean(entry && host && host !== addressHost(entry.baseUrl ?? ""));
  const needsKey = !entry || only === "key" || moved || !entry.hasKey;
  const ready = name.trim() !== "" && address.trim() !== "" && (!needsKey || masked.ready);
  const { connecting } = provider;
  const errorAt = (field: CustomProviderField) => (problem?.field === field ? problem.message : null);
  const edit = (field: CustomProviderField, set: () => void) => {
    if (problem?.field === field || problem?.field === null) setProblem(null);
    set();
  };

  const submit = async () => {
    if (!ready || connecting) return;
    const named = CustomProviderName.safeParse(name);
    if (!named.success) return setProblem({ field: "name", message: named.error.issues[0]!.message });
    setProblem(null);
    const key = needsKey ? { key: masked.read() } : {};
    try {
      const result = await provider.connect(
        only === "key" ? key : { name: named.data, baseUrl: address.trim(), ...key },
      );
      if (result?.status === "saved") setSaved(result.id);
      else if (result?.status === "failed") setProblem(result);
    } catch (error) {
      setProblem({ field: null, message: errorMessage(error) });
    }
  };

  const title = !entry
    ? "Add your own provider"
    : only !== "key"
      ? `Change ${entry.label}`
      : `${entry.hasKey ? "Replace" : "Add"} ${entry.label} key`;
  return (
    <FormDialog
      wide
      unsaved={!saved && (masked.typed || name !== (entry?.label ?? "") || address !== (entry?.baseUrl ?? ""))}
      onClose={onClose}
      title={title}
      description={
        entry ? "Duck Bot tests the connection before it saves." : "Works with any OpenAI-compatible server."
      }
      error={problem?.field === null ? problem.message : null}
      primaryAction={{
        label: problem ? "Try again" : entry ? "Save" : "Connect",
        disabled: !ready,
        loading: connecting,
        loadingLabel: "Connecting…",
        onAction: () => void submit(),
      }}
      // It stops the test, and the text stays in the form.
      {...(connecting ? { secondaryAction: { label: "Cancel", onAction: provider.cancel } } : {})}
    >
      {only === "key" ? null : (
        <>
          <TextField
            id="provider-name"
            label="Name"
            placeholder="Together AI"
            autoFocus
            value={name}
            error={errorAt("name")}
            onChange={(next) => edit("name", () => setName(next))}
            onEnter={() => void submit()}
          />
          <TextField
            id="provider-address"
            label="Address"
            placeholder="https://api.together.xyz/v1"
            inputMode="url"
            value={address}
            error={errorAt("address")}
            onChange={(next) => edit("address", () => setAddress(next))}
            onEnter={() => void submit()}
          />
        </>
      )}
      {needsKey ? (
        <>
          <MaskedField
            keyIcon
            id="provider-key"
            label="Key"
            placeholder="Paste your key"
            autoFocus={only === "key"}
            masked={{ ...masked, onChange: (next) => edit("key", () => masked.onChange(next)) }}
            disabled={connecting}
            error={errorAt("key")}
            onEnter={() => void submit()}
          />
          <Text className="text-sm text-muted-foreground">
            {moved
              ? "This is a different server, so it needs its own key."
              : "The key goes to the Vault. Bots never see it."}
          </Text>
        </>
      ) : null}
    </FormDialog>
  );
}

/** Adds one Model by its ID, or sets the levels of a Model that is on the list (Figma 10.10 G51 and M46). */
export function AddModelDialog({
  entry,
  onClose,
}: {
  entry: VendorEntry & { provider: CustomProviderId };
  onClose: () => void;
}) {
  const update = useUpdateVendor();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Effort[] | null>(null);
  const parsed = CustomModelId.safeParse(text);
  const { model: id } = customModelRef(entry.provider, parsed.data ?? "");
  const listed = parsed.success ? entry.models.find((m) => m.id === id) : undefined;
  const levels = picked ?? listed?.effort ?? [];
  const { isSuccess } = update;
  const done = useEffectEvent(onClose);
  useEffect(() => {
    if (isSuccess) done();
  }, [isSuccess]);
  const submit = () => {
    if (!parsed.success || update.isPending) return;
    const effort = Effort.options.filter((e) => levels.includes(e));
    const model = { ...listed, id, enabled: true, effort };
    update.mutate({
      vendor: entry.provider,
      models: withOwnModel(entry.models, model),
    });
  };
  const invalid = text.trim() !== "" && !parsed.success;
  return (
    <FormDialog
      wide
      unsaved={!isSuccess && (text !== "" || picked !== null)}
      onClose={onClose}
      title="Add a model"
      description="Copy the ID from your provider."
      primaryAction={{
        label: listed ? "Save model" : "Add model",
        disabled: !parsed.success,
        loading: update.isPending,
        loadingLabel: "Saving…",
        onAction: submit,
      }}
    >
      <TextField
        id="model-id"
        label="Model ID"
        placeholder="deepseek-ai/DeepSeek-V4"
        autoFocus
        value={text}
        error={invalid ? "Enter a model ID without spaces." : update.error ? errorMessage(update.error) : null}
        {...(listed ? { hint: "This model is on the list. You can change its effort levels." } : {})}
        onChange={(next) => {
          update.reset();
          setText(next);
        }}
        onEnter={submit}
      />
      <Field>
        <FieldLabel>Effort levels</FieldLabel>
        <ToggleGroup
          type="multiple"
          aria-label="Effort levels"
          value={levels}
          onValueChange={(next: string[]) => setPicked(next as Effort[])}
          className="w-full flex-row flex-wrap"
        >
          {Effort.options.map((level) => (
            <ToggleGroupItem
              key={level}
              value={level}
              className={
                (PLATFORM as string) === "web"
                  ? "min-h-9 border border-border px-3 shadow-solid-raised data-pressed:bg-primary data-pressed:text-primary-foreground"
                  : levels.includes(level)
                    ? "min-h-9 border border-primary bg-primary px-3 shadow-solid-raised"
                    : "min-h-9 border border-border px-3 shadow-solid-raised"
              }
            >
              {(PLATFORM as string) !== "web" && levels.includes(level) ? (
                <Text className="text-sm font-medium text-primary-foreground">{EFFORT_LABELS[level]}</Text>
              ) : (
                EFFORT_LABELS[level]
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldDescription>Pick what the model supports. Not sure? Pick none.</FieldDescription>
      </Field>
    </FormDialog>
  );
}
