import { cn } from "../../lib/cn";
import { ChevronDown, ChevronUp, CircleAlert, TriangleAlert } from "lucide-react";
import { ThreadCard } from "../card/thread-card";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Spinner } from "../ui/spinner";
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
        <div className="flex justify-end">
          <Button variant="outline" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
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
    <div data-slot="model-error" className={cn("flex w-full flex-col gap-3", className)}>
      <Alert variant="destructive" className="bg-card">
        <CircleAlert />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
      </Alert>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
        <Button onClick={onUpdateKey}>Update key</Button>
      </div>
    </div>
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
      <ol className="flex list-inside list-decimal flex-col gap-1">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </ThreadCard>
  );
}

/** Group hit its round limit: `Continue` then `Request summary`. */
export function RoundLimit({ onContinue, onSummary, pending, className }: RoundLimitProps) {
  return (
    <ThreadCard
      className={className}
      title={
        <span className="flex items-center gap-2">
          <TriangleAlert className="size-4" aria-hidden />
          Round limit reached
        </span>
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

function ChoiceRow({ choice, control, checked }: { choice: Choice; control: React.ReactNode; checked: boolean }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-surface border border-border px-3 py-3 transition-colors hover:bg-muted/50",
        checked && "border-primary/30 bg-alpha-primary-5",
      )}
    >
      <span className="pt-0.5">{control}</span>
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{choice.label}</span>
        {choice.description ? <span className="text-muted-foreground">{choice.description}</span> : null}
      </span>
    </label>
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
      className={cn("[overflow-wrap:anywhere]", className)}
      title={title}
      description={description}
      primaryAction={{ ...primaryAction, disabled: primaryAction.disabled ?? !value }}
      secondaryAction={secondaryAction}
      footer={
        busyLabel ? (
          <div role="status" className="flex items-center justify-end gap-2 text-muted-foreground">
            <Spinner className="size-4" aria-hidden />
            {busyLabel}
          </div>
        ) : undefined
      }
    >
      <RadioGroup
        aria-label={title}
        value={value}
        onValueChange={onValueChange}
        disabled={Boolean(busyLabel)}
        className="flex flex-col gap-2"
      >
        {choices.map((choice) => (
          <ChoiceRow
            key={choice.id}
            choice={choice}
            checked={value === choice.id}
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
          <FieldLabel htmlFor={field.id} className="font-medium">
            {field.label}
          </FieldLabel>
          <Input
            id={field.id}
            value={field.value}
            placeholder={field.placeholder}
            aria-invalid={field.error ? true : undefined}
            onChange={(e) => onFieldChange?.(field.id, e.target.value)}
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
          onClick={() => onCollapsedChange?.(!collapsed)}
        >
          {collapsed ? <ChevronUp /> : <ChevronDown />}
        </Button>
      }
    >
      {collapsed ? null : multiple ? (
        <div className="flex flex-col gap-2">
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              checked={value.includes(choice.id)}
              control={
                <Checkbox
                  checked={value.includes(choice.id)}
                  onCheckedChange={(on) => toggle(choice.id, on === true)}
                  aria-label={choice.label}
                />
              }
            />
          ))}
        </div>
      ) : (
        <RadioGroup value={value[0]} onValueChange={(id) => onValueChange?.([id])} className="flex flex-col gap-2">
          {choices.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              checked={value[0] === choice.id}
              control={<RadioGroupItem value={choice.id} aria-label={choice.label} />}
            />
          ))}
        </RadioGroup>
      )}
    </ThreadCard>
  );
}
