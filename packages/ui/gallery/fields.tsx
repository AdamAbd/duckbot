import { Bold, Search } from "lucide-react";
import type { ReactNode } from "react";
import {
  Button,
  Checkbox,
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxInput,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  NativeSelect,
  NativeSelectOption,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
} from "../src/index";

const STATES = [
  ["Rest", {}],
  ["Invalid", { "aria-invalid": true }],
  ["Disabled", { disabled: true }],
] as const;
type State = (typeof STATES)[number][1];

const CONTROLS: Record<string, (state: State, label: string) => ReactNode> = {
  Input: (state, label) => <Input aria-label={label} placeholder="name@email.com" {...state} />,
  "Input Group": (state, label) => (
    <InputGroup>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput aria-label={label} placeholder="Search chats" {...state} />
      <InputGroupAddon align="inline-end">
        <InputGroupText>12 results</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  ),
  Textarea: (state, label) => <Textarea aria-label={label} placeholder="Instructions" {...state} />,
  Select: (state, label) => (
    <Select disabled={"disabled" in state}>
      <SelectTrigger aria-label={label} {...state}>
        <SelectValue placeholder="Language" />
      </SelectTrigger>
    </Select>
  ),
  "Native Select": (state, label) => (
    <NativeSelect aria-label={label} {...state}>
      <NativeSelectOption>Language</NativeSelectOption>
    </NativeSelect>
  ),
  Combobox: (state, label) => (
    <Combobox items={[]}>
      <ComboboxInput aria-label={label} placeholder="Language" {...state} />
    </Combobox>
  ),
  Checkbox: (state, label) => (
    <>
      <Checkbox aria-label={label} {...state} />
      <Checkbox aria-label={`${label}, on`} defaultChecked {...state} />
    </>
  ),
  "Radio Group": (state, label) => (
    <RadioGroup defaultValue="a" className="flex w-auto gap-4">
      <RadioGroupItem value="b" aria-label={label} {...state} />
      <RadioGroupItem value="a" aria-label={`${label}, on`} {...state} />
    </RadioGroup>
  ),
  Switch: (state, label) => (
    <>
      <Switch aria-label={label} {...state} />
      <Switch aria-label={`${label}, on`} defaultChecked {...state} />
      <Switch size="sm" aria-label={`${label}, small`} {...state} />
      <Switch size="sm" aria-label={`${label}, small, on`} defaultChecked {...state} />
    </>
  ),
};

function Choices({ disabled }: { disabled: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <Toggle aria-label="Bold" disabled={disabled}>
        <Bold />
      </Toggle>
      <Toggle aria-label="Bold, on" defaultPressed disabled={disabled}>
        <Bold />
      </Toggle>
      <ToggleGroup type="single" variant="outline" defaultValue="a" disabled={disabled}>
        <ToggleGroupItem value="a">Day</ToggleGroupItem>
        <ToggleGroupItem value="b">Week</ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup type="single" variant="track" size="sm" defaultValue="a" disabled={disabled}>
        <ToggleGroupItem value="a">Limits</ToggleGroupItem>
        <ToggleGroupItem value="b">Bots</ToggleGroupItem>
      </ToggleGroup>
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a" disabled={disabled}>
            Simple
          </TabsTrigger>
          <TabsTrigger value="b" disabled={disabled}>
            Custom
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Button variant="secondary" size="sm" aria-pressed disabled={disabled}>
        Active filter
      </Button>
      <Button variant="secondary" size="sm" aria-pressed={false} disabled={disabled}>
        Filter
      </Button>
    </div>
  );
}

/** Each field and choice in light and dark. Hover, press and focus are live. */
export function Fields() {
  return (
    <>
      {["light", "dark"].map((theme) => (
        <div
          key={theme}
          data-theme={theme}
          className={`${theme} flex w-[1056px] flex-col gap-6 rounded-surface bg-background p-8 text-sm text-foreground`}
        >
          <div className="grid grid-cols-[120px_repeat(3,1fr)] items-center gap-x-6 gap-y-4">
            <span />
            {STATES.map(([name]) => (
              <span key={name} className="text-muted-foreground">
                {name}
              </span>
            ))}
            {Object.entries(CONTROLS).map(([name, control]) => (
              <div key={name} className="contents">
                <span>{name}</span>
                {STATES.map(([state, props]) => (
                  <div key={state} className="flex items-center gap-4">
                    {control(props, `${name}, ${state}`)}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <Combobox items={["Research Bot"]} multiple defaultValue={["Research Bot"]}>
            <ComboboxChips className="w-64">
              <ComboboxChip>Research Bot</ComboboxChip>
              <ComboboxChipsInput aria-label="Bots" />
            </ComboboxChips>
          </Combobox>
          <Field data-invalid className="w-64">
            <FieldLabel htmlFor={`email-${theme}`}>Email</FieldLabel>
            <Input id={`email-${theme}`} aria-invalid defaultValue="alex@" />
            <FieldDescription>Your Bots accept work from this address.</FieldDescription>
            <FieldError>Enter a full address.</FieldError>
          </Field>
          <Choices disabled={false} />
          <Choices disabled />
        </div>
      ))}
    </>
  );
}
