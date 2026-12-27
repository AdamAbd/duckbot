/**
 * Generative UI (OpenUI Lang, `@openuidev/react-lang` 1.3). A Bot reply may carry one fenced
 * ```openui block; this library renders it with Duck Bot components on web and native (the
 * imports below resolve to `.web.tsx` / `.native.tsx`). Core components include Card, Stack, Text, Plan, Question,
 * Button, Buttons, ChoiceList (+ Choice items), Form, Input, Select, Checkbox, FollowUps.
 *
 * Security (mandatory, harness.md "Server source of truth"): this library has no Approval, Profile
 * Proposal, or Secret component and no action that calls an API. Model output can only send a chat
 * message or a form, and a form passes server Zod (`POST /api/genui/forms`) before the chat uses it.
 * Unknown components (`Approval(...)`) are dropped by the parser.
 */
import {
  createLibrary,
  defineComponent,
  FormNameContext,
  Renderer,
  useFormName,
  useGetFieldValue,
  useIsStreaming,
  useRenderNode,
  useSetFieldValue,
  useTriggerAction,
  type ActionEvent,
} from "@openuidev/react-lang";
import { createContext, useContext, useState, type ReactNode } from "react";
import { z } from "zod/v4";
import { cn } from "../../lib/cn";
import { ThreadCard } from "../card/thread-card";
import { ChoiceListCard, DockedQuestion, PlanCard } from "../chat/chat-cards";
import { Box, Text } from "../ui/box";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

type Node = { props?: Record<string, unknown> } | Record<string, unknown> | string | null | undefined;

/** Element nodes keep their arguments in `props`; object literals are used as they are. */
function propsOf(node: Node): Record<string, unknown> {
  if (!node || typeof node !== "object") return {};
  const p = (node as { props?: unknown }).props;
  return p && typeof p === "object" ? (p as Record<string, unknown>) : (node as Record<string, unknown>);
}
const str = (v: unknown, max = 300) =>
  typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "";

const children = z.array(z.any());

const Card = defineComponent({
  name: "Card",
  description: "A card with a title and child components.",
  props: z.object({ title: z.string(), children, description: z.string().optional() }),
  component: ({ props }) => {
    const render = useRenderNode();
    return (
      <ThreadCard title={props.title} description={props.description}>
        <Box className="flex flex-col gap-3">{render(props.children)}</Box>
      </ThreadCard>
    );
  },
});

const Stack = defineComponent({
  name: "Stack",
  description: "Lays out children in a column (default) or a row.",
  props: z.object({ children, direction: z.enum(["column", "row"]).optional() }),
  component: ({ props }) => {
    const render = useRenderNode();
    return (
      <Box className={cn("flex gap-2", props.direction === "row" ? "flex-row flex-wrap" : "flex-col")}>
        {render(props.children)}
      </Box>
    );
  },
});

const TextPart = defineComponent({
  name: "Text",
  description: "A short paragraph. tone: default or muted.",
  props: z.object({ text: z.string(), tone: z.enum(["default", "muted"]).optional() }),
  component: ({ props }) => (
    <Text className={cn("text-sm", props.tone === "muted" ? "text-muted-foreground" : "text-foreground")}>
      {props.text}
    </Text>
  ),
});

const ButtonPart = defineComponent({
  name: "Button",
  description: "Sends its label as the User's reply.",
  props: z.object({ label: z.string(), variant: z.enum(["default", "outline"]).optional() }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <Button
        size="sm"
        variant={props.variant === "outline" ? "outline" : "default"}
        disabled={streaming}
        onClick={() => void trigger(props.label)}
      >
        {props.label}
      </Button>
    );
  },
});

const Buttons = defineComponent({
  name: "Buttons",
  description: "A row of Button components (at most 2).",
  props: z.object({ buttons: children }),
  component: ({ props }) => {
    const render = useRenderNode();
    // The main action is first, in each order that the Model writes.
    const outline = (b: { props?: { variant?: string } } | null) => Number(b?.props?.variant === "outline");
    const buttons = props.buttons.slice(0, 2).sort((a, b) => outline(a) - outline(b));
    return <Box className="flex flex-row flex-wrap gap-2">{render(buttons)}</Box>;
  },
});

const Choice = defineComponent({
  name: "Choice",
  description: "One option of a ChoiceList: id, label, optional description.",
  props: z.object({ id: z.string(), label: z.string(), description: z.string().optional() }),
  component: () => null,
});

const PastTurn = createContext(false);

const Plan = defineComponent({
  name: "Plan",
  description: "A proposed plan. Each button sends a chat reply only.",
  props: z.object({ title: z.string(), steps: z.array(z.string()), description: z.string().optional() }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const past = useContext(PastTurn);
    const [sent, setSent] = useState(false);
    const respond = (message: string) => {
      if (!past && !streaming && !sent) {
        setSent(true);
        void trigger(message);
      }
    };
    const steps = Array.from(new Set(props.steps.map((s) => str(s)).filter(Boolean))).slice(0, 10);
    if (!steps.length) return null;
    return (
      <PlanCard
        title={str(props.title)}
        description={str(props.description)}
        steps={steps}
        disabled={past || streaming || sent}
        onChange={() => respond("I want to change the plan.")}
        onGo={() => respond("Go ahead with this plan.")}
      />
    );
  },
});
const Question = defineComponent({
  name: "Question",
  description: "Ask one question. The User can select a choice or type a reply.",
  props: z.object({ title: z.string(), choices: z.array(z.string()) }),
  component: ({ props }) => {
    const [value, setValue] = useState<string[]>([]);
    const past = useContext(PastTurn);
    const [collapsed, setCollapsed] = useState(false);
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    if (past) return <Text>{str(props.title)}</Text>;
    const choices = Array.from(new Set(props.choices.map((s) => str(s, 110)).filter(Boolean)))
      .slice(0, 5)
      .map((label) => ({ id: label, label }));
    return (
      <Box className="flex flex-col gap-2">
        <DockedQuestion
          meta="Question"
          question={str(props.title)}
          choices={choices}
          value={value}
          onValueChange={setValue}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
        />
        {!collapsed && value[0] ? (
          <Button disabled={streaming} onClick={() => void trigger(value[0]!)}>
            Send answer
          </Button>
        ) : null}
      </Box>
    );
  },
});
const ChoiceList = defineComponent({
  name: "ChoiceList",
  description: "Single choice: name, title, Choice items, submit label. Sends the chosen label as the reply.",
  props: z.object({ name: z.string(), title: z.string(), choices: children, submitLabel: z.string().optional() }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const [value, setValue] = useState<string>();
    const choices = props.choices
      .map((c) => propsOf(c as Node))
      .map((p) => ({ id: str(p.id, 60), label: str(p.label, 120), description: str(p.description) || undefined }))
      .filter((c) => c.id && c.label)
      .slice(0, 8);
    const picked = choices.find((c) => c.id === value);
    return (
      <ChoiceListCard
        title={props.title}
        choices={choices}
        value={value}
        onValueChange={setValue}
        primaryAction={{
          label: props.submitLabel || "Continue",
          disabled: streaming || !picked,
          onAction: () => picked && void trigger(picked.label),
        }}
      />
    );
  },
});

const Form = defineComponent({
  name: "Form",
  description: "A named form: title, fields (Input, Select, Checkbox), submit label. Values are checked by the server.",
  props: z.object({ name: z.string(), title: z.string(), fields: children, submitLabel: z.string().optional() }),
  component: ({ props }) => {
    const render = useRenderNode();
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const label = props.submitLabel || "Send";
    return (
      <ThreadCard
        title={props.title}
        primaryAction={{ label, disabled: streaming, onAction: () => void trigger(label, props.name) }}
      >
        <FormNameContext.Provider value={props.name}>
          <Box className="flex flex-col gap-3">{render(props.fields)}</Box>
        </FormNameContext.Provider>
      </ThreadCard>
    );
  },
});

function useField(name: string, type: string) {
  const form = useFormName();
  const get = useGetFieldValue();
  const set = useSetFieldValue();
  const raw = get(form, name) as unknown;
  const value = raw && typeof raw === "object" && "value" in raw ? (raw as { value: unknown }).value : raw;
  return [value, (next: unknown) => set(form, type, name, next)] as const;
}

const InputPart = defineComponent({
  name: "Input",
  description: "A text field inside a Form: name, label, placeholder.",
  props: z.object({ name: z.string(), label: z.string(), placeholder: z.string().optional() }),
  component: ({ props }) => {
    const [value, setValue] = useField(props.name, "Input");
    return (
      <Field className="gap-2">
        <FieldLabel className="font-medium">{props.label}</FieldLabel>
        <Input
          value={typeof value === "string" ? value : ""}
          placeholder={props.placeholder}
          aria-label={props.label}
          onChange={(e: { target: { value: string } }) => setValue(e.target.value.slice(0, 2000))}
        />
      </Field>
    );
  },
});

const SelectPart = defineComponent({
  name: "Select",
  description: "A dropdown inside a Form: name, label, options (strings).",
  props: z.object({ name: z.string(), label: z.string(), options: z.array(z.string()) }),
  component: ({ props }) => {
    const [value, setValue] = useField(props.name, "Select");
    const options = props.options.slice(0, 20);
    return (
      <Field className="gap-2">
        <FieldLabel className="font-medium">{props.label}</FieldLabel>
        <Select value={typeof value === "string" ? value : undefined} onValueChange={(v: string) => setValue(v)}>
          <SelectTrigger aria-label={props.label} className="w-full">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  },
});

const CheckboxPart = defineComponent({
  name: "Checkbox",
  description: "A yes/no box inside a Form: name, label.",
  props: z.object({ name: z.string(), label: z.string() }),
  component: ({ props }) => {
    const [value, setValue] = useField(props.name, "Checkbox");
    return (
      <Field orientation="horizontal" className="items-center gap-3">
        <Checkbox
          checked={value === true}
          aria-label={props.label}
          onCheckedChange={(next: boolean | "indeterminate") => setValue(next === true)}
        />
        <FieldLabel>{props.label}</FieldLabel>
      </Field>
    );
  },
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "Up to 3 short follow-up replies the User can tap.",
  props: z.object({ items: z.array(z.string()) }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <Box className="flex flex-row flex-wrap gap-2">
        {props.items.slice(0, 3).map((item) => (
          <Button key={item} size="sm" variant="outline" disabled={streaming} onClick={() => void trigger(item)}>
            {item}
          </Button>
        ))}
      </Box>
    );
  },
});

/**
 * The Duck Bot OpenUI library. Its component names are the whole vocabulary a Model can use.
 * It is built on first use, not at module load: `createLibrary` calls `crypto.randomUUID()`,
 * which Cloudflare Workers do not allow in the global scope.
 */
let library: ReturnType<typeof createLibrary> | undefined;
export function genuiLibrary(): ReturnType<typeof createLibrary> {
  library ??= createLibrary({
    root: "Card",
    components: [
      Card,
      Stack,
      TextPart,
      ButtonPart,
      Buttons,
      Choice,
      Plan,
      Question,
      ChoiceList,
      Form,
      InputPart,
      SelectPart,
      CheckboxPart,
      FollowUps,
    ],
  });
  return library;
}

/** Names the library renders. Anything else in model output (for example `Approval`) is dropped. */
export const GENUI_COMPONENTS = [
  "Card",
  "Stack",
  "Text",
  "Button",
  "Buttons",
  "Choice",
  "Plan",
  "Question",
  "ChoiceList",
  "Form",
  "Input",
  "Select",
  "Checkbox",
  "FollowUps",
] as const;

/** A Bot text split around its first ```openui block. `closed` is false while the block streams. */
export interface GenUiParts {
  before: string;
  source: string | null;
  closed: boolean;
  after: string;
}

export function splitGenUi(text: string): GenUiParts {
  const open = /```openui[^\n]*\n/.exec(text);
  if (!open) return { before: text, source: null, closed: false, after: "" };
  const start = open.index + open[0].length;
  const end = text.indexOf("```", start);
  if (end < 0)
    return { before: text.slice(0, open.index).trimEnd(), source: text.slice(start), closed: false, after: "" };
  return {
    before: text.slice(0, open.index).trimEnd(),
    source: text.slice(start, end),
    closed: true,
    after: text.slice(end + 3).trimStart(),
  };
}

/** Wire shape of a submitted form (server `GenUiFormSubmission`): fields wrapped as `{ value }`. */
export interface GenUiFormPayload {
  formName: string;
  fields: Record<string, { value: unknown }>;
}

/** `formState` from OpenUI (`{ [form]: { field: { value, componentType } } }`) to the wire shape. */
export function toFormPayload(formName: string, formState: unknown): GenUiFormPayload {
  const scoped = (formState as Record<string, unknown> | undefined)?.[formName];
  const fields: Record<string, { value: unknown }> = {};
  if (scoped && typeof scoped === "object") {
    for (const [name, raw] of Object.entries(scoped as Record<string, unknown>)) {
      fields[name] = {
        value: raw && typeof raw === "object" && "value" in raw ? (raw as { value: unknown }).value : raw,
      };
    }
  }
  return { formName, fields };
}

export interface GenUiProps {
  /** OpenUI Lang source (the inside of the ```openui block). */
  source: string;
  /** True while the Bot reply streams: the card renders progressively and actions wait. */
  streaming?: boolean;
  /** Keep old questions and plans inactive after the User replies. */
  pastTurn?: boolean;
  /** Send the selected text as a chat reply. */
  onReply?: (text: string) => void;
  /** A Form submit. The app validates it on the server before it sends anything. */
  onSubmitForm?: (payload: GenUiFormPayload) => void;
  className?: string;
}

/**
 * Unknown components (for example an `Approval` the model made up) are dropped
 * on purpose, with no error banner and no console output (AGENTS.md "Privacy in Logs").
 */
function onGenUiErrors(): void {}

/** Renders one OpenUI Lang block with the Duck Bot library. */
export function GenUi({
  source,
  pastTurn = false,
  streaming = false,
  onReply,
  onSubmitForm,
  className,
}: GenUiProps): ReactNode {
  const onAction = (event: ActionEvent) => {
    if (event.type !== "continue_conversation") return;
    if (event.formName) onSubmitForm?.(toFormPayload(event.formName, event.formState));
    else if (event.humanFriendlyMessage) onReply?.(event.humanFriendlyMessage.slice(0, 500));
  };
  return (
    <Box className={cn("flex w-full flex-col", className)}>
      <PastTurn.Provider value={pastTurn}>
        <Renderer
          library={genuiLibrary()}
          response={source}
          isStreaming={streaming}
          onAction={onAction}
          onError={onGenUiErrors}
        />
      </PastTurn.Provider>
    </Box>
  );
}
