import { ChevronDown, ChevronUp, CircleAlert, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert.native";
import { Button } from "../ui/button.native";
import { Checkbox } from "../ui/checkbox.native";
import { Field, FieldError, FieldLabel } from "../ui/field.native";
import { Input } from "../ui/input.native";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group.native";
import { Spinner } from "../ui/spinner.native";
import type {
  Choice,
  ChoiceListCardProps,
  DockedQuestionProps,
  ErrorCardProps,
  FormCardProps,
  ModelErrorProps,
  PlanCardProps,
  RoundLimitProps,
} from "./chat-cards.types";

/** A turn or Routine run failed: one card, one Outline button. */
export function ErrorCard({ title, description, onRetry, retryLabel = "Try again", className }: ErrorCardProps) {
  return (
    <ThreadCard
      className={className}
      title={title}
      description={description}
      footer={
        <View className="flex-row justify-end">
          <Button variant="outline" onPress={onRetry}>
            {retryLabel}
          </Button>
        </View>
      }
    />
  );
}

/** Model call failed: Alert, then `Try again` (Outline) and `Update key`. */
export function ModelError({
  title = "Your model key was rejected",
  description = "Update it in Settings. Your message is saved.",
  onRetry,
  onUpdateKey,
  className,
}: ModelErrorProps) {
  return (
    <View className={cn("w-full flex-col gap-3", className)}>
      <Alert variant="destructive" className="bg-card">
        <Icon as={CircleAlert} className="text-destructive" />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
      </Alert>
      <View className="flex-row justify-end gap-2">
        <Button variant="outline" onPress={onRetry}>
          Try again
        </Button>
        <Button onPress={onUpdateKey}>Update key</Button>
      </View>
    </View>
  );
}

/** Before a big job the Bot shows its plan and waits: `Change` then `Go ahead`. */
export function PlanCard({ title, description, steps, onChange, onGo, className, disabled }: PlanCardProps) {
  return (
    <ThreadCard
      className={className}
      title={title}
      description={description}
      secondaryAction={{ label: "Change", disabled, onAction: onChange }}
      primaryAction={{ label: "Go ahead", disabled, onAction: onGo }}
    >
      <View className="flex-col gap-1">
        {steps.map((step, i) => (
          <View key={step} className="flex-row gap-1">
            <Text>{i + 1}.</Text>
            <Text className="flex-1">{step}</Text>
          </View>
        ))}
      </View>
    </ThreadCard>
  );
}

/** Group hit its round limit: `Continue` then `Request summary`. */
export function RoundLimit({ onContinue, onSummary, pending, className }: RoundLimitProps) {
  return (
    <ThreadCard
      className={className}
      title={
        <View className="flex-row items-center gap-2">
          <Icon as={TriangleAlert} />
          <Text className="font-medium">Round limit reached</Text>
        </View>
      }
      description="Bots stopped replying. Ask for a summary or let them continue."
      secondaryAction={{
        label: "Continue",
        onAction: onContinue,
        disabled: Boolean(pending),
        loading: pending === "continue",
        loadingLabel: "Continuing…",
      }}
      primaryAction={{
        label: "Request summary",
        onAction: onSummary,
        disabled: Boolean(pending),
        loading: pending === "summary",
        loadingLabel: "Requesting…",
      }}
    />
  );
}

function ChoiceRow({
  choice,
  control,
  checked,
  onPress,
}: {
  choice: Choice;
  control: ReactNode;
  checked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      aria-checked={checked}
      className={cn(
        "flex-row items-start gap-3 rounded-surface border px-3 py-3 active:bg-alpha-muted-50",
        checked ? "border-alpha-primary-30 bg-alpha-primary-5" : "border-border",
      )}
    >
      <View className="pt-0.5">{control}</View>
      <View className="min-w-0 flex-1 flex-col gap-0.5">
        <Text className="font-medium">{choice.label}</Text>
        {choice.description ? <Text className="text-muted-foreground">{choice.description}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Hand-coded Choice List card (Generative UI look; OpenUI ships in Phase 2). */
export function ChoiceListCard({
  title,
  description,
  choices,
  value,
  onValueChange,
  children,
  busyLabel,
  primaryAction,
  secondaryAction,
  className,
}: ChoiceListCardProps) {
  return (
    <ThreadCard
      className={className}
      title={title}
      description={description}
      primaryAction={{ ...primaryAction, disabled: primaryAction.disabled ?? !value }}
      secondaryAction={secondaryAction}
      footer={
        busyLabel ? (
          <View role="status" className="flex-row items-center justify-end gap-2">
            <Spinner className="size-4" />
            <Text className="text-muted-foreground">{busyLabel}</Text>
          </View>
        ) : undefined
      }
    >
      <RadioGroup value={value} onValueChange={onValueChange} disabled={Boolean(busyLabel)} className="flex-col gap-2">
        {choices.map((choice) => (
          <ChoiceRow
            key={choice.id}
            choice={choice}
            checked={value === choice.id}
            onPress={() => (busyLabel ? undefined : onValueChange?.(choice.id))}
            control={<RadioGroupItem value={choice.id} aria-label={choice.label} />}
          />
        ))}
      </RadioGroup>
      {children}
    </ThreadCard>
  );
}

/** Hand-coded Form card. A field with `error` shows the Invalid state. */
export function FormCard({
  title,
  description,
  fields,
  onFieldChange,
  primaryAction,
  secondaryAction,
  className,
}: FormCardProps) {
  return (
    <ThreadCard
      className={className}
      title={title}
      description={description}
      primaryAction={primaryAction}
      secondaryAction={secondaryAction}
    >
      {fields.map((field) => (
        <Field key={field.id} data-invalid={field.error ? true : undefined} className="gap-2">
          <FieldLabel className="font-medium">{field.label}</FieldLabel>
          <Input
            value={field.value}
            placeholder={field.placeholder}
            aria-invalid={field.error ? true : undefined}
            onValueChange={(text: string) => onFieldChange?.(field.id, text)}
          />
          {field.error ? <FieldError>{field.error}</FieldError> : null}
        </Field>
      ))}
    </ThreadCard>
  );
}

/** A question from the Bot docked 8 px above the Composer. The User answers here or types. */
export function DockedQuestion({
  meta,
  question,
  choices,
  multiple = false,
  value = [],
  onValueChange,
  collapsed = false,
  onCollapsedChange,
  className,
}: DockedQuestionProps) {
  const toggle = (id: string, on: boolean) =>
    onValueChange?.(on ? [...value.filter((v) => v !== id), id] : value.filter((v) => v !== id));
  return (
    <ThreadCard
      className={className}
      meta={meta}
      title={question}
      headerAside={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={collapsed ? "Expand question" : "Collapse question"}
          onPress={() => onCollapsedChange?.(!collapsed)}
        >
          <Icon as={collapsed ? ChevronUp : ChevronDown} />
        </Button>
      }
    >
      {collapsed ? null : multiple ? (
        <View className="flex-col gap-2">
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              checked={value.includes(choice.id)}
              onPress={() => toggle(choice.id, !value.includes(choice.id))}
              control={
                <Checkbox
                  checked={value.includes(choice.id)}
                  onCheckedChange={(on: boolean) => toggle(choice.id, on)}
                  aria-label={choice.label}
                />
              }
            />
          ))}
        </View>
      ) : (
        <RadioGroup value={value[0]} onValueChange={(id: string) => onValueChange?.([id])} className="flex-col gap-2">
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              checked={value[0] === choice.id}
              onPress={() => onValueChange?.([choice.id])}
              control={<RadioGroupItem value={choice.id} aria-label={choice.label} />}
            />
          ))}
        </RadioGroup>
      )}
    </ThreadCard>
  );
}
