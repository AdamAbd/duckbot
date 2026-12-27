import { cn } from "../../lib/cn";
import { DuckAvatar } from "../brand/duck-avatar";
import { FieldLegend, FieldSet } from "../ui/field";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "../ui/item";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import type {
  ChoiceSectionProps,
  FilterBarProps,
  FilterSelectProps,
  GroupHeaderProps,
  ListSectionItem,
  ListSectionProps,
  PageHeaderProps,
} from "./page.types";

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cn("flex w-full items-start justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function GroupHeader({ label, meta, action, className }: GroupHeaderProps) {
  return (
    <div data-slot="group-header" className={cn("flex w-full items-baseline gap-2 text-sm", className)}>
      <span className="font-medium text-foreground">{label}</span>
      {meta ? <span className="text-muted-foreground">{meta}</span> : null}
      {action ? <span className="ml-auto">{action}</span> : null}
    </div>
  );
}

function ListRow({ item }: { item: ListSectionItem }) {
  const inner = (
    <>
      {item.media ? <ItemMedia>{item.media}</ItemMedia> : null}
      <ItemContent>
        <ItemTitle>{item.title}</ItemTitle>
        {item.description ? <ItemDescription>{item.description}</ItemDescription> : null}
      </ItemContent>
      {item.actions ? <ItemActions>{item.actions}</ItemActions> : null}
    </>
  );
  return (
    <Item size="sm" className="rounded-none px-4 py-3" asChild={Boolean(item.onSelect)}>
      {item.onSelect ? (
        <button type="button" onClick={item.onSelect} className="w-full text-left hover:bg-muted/50">
          {inner}
        </button>
      ) : (
        inner
      )}
    </Item>
  );
}

export function ListSection({ legend, items, children, className }: ListSectionProps) {
  return (
    <FieldSet data-slot="list-section" className={cn("w-full gap-1.5", className)}>
      {legend ? <FieldLegend className="mb-0 text-sm font-medium">{legend}</FieldLegend> : null}
      <div className="overflow-hidden rounded-surface border border-border bg-card">
        {children ?? (
          <ItemGroup className="gap-0">
            {items?.map((item, i) => (
              <div key={item.id}>
                {i > 0 ? <ItemSeparator className="my-0" /> : null}
                <ListRow item={item} />
              </div>
            ))}
          </ItemGroup>
        )}
      </div>
    </FieldSet>
  );
}

export function ChoiceSection({ legend, options, value, onValueChange, className }: ChoiceSectionProps) {
  return (
    <FieldSet data-slot="choice-section" className={cn("w-full gap-1.5", className)}>
      <FieldLegend className="mb-0 text-sm font-medium">{legend}</FieldLegend>
      <RadioGroup value={value} onValueChange={onValueChange} className="gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex cursor-pointer items-start gap-2 rounded-surface border border-border bg-card p-3 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-50"
          >
            {o.icon ? (
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">{o.icon}</span>
            ) : null}
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-medium">{o.title}</span>
              {o.description ? <span className="text-muted-foreground">{o.description}</span> : null}
            </span>
            <RadioGroupItem value={o.value} disabled={o.disabled} aria-label={o.title} className="self-center" />
          </label>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}

export function FilterSelect({ options, value, onValueChange, label, className }: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm" aria-label={label} className={cn("w-auto", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="w-[200px] min-w-[200px]">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.character ? <DuckAvatar character={o.character} size={16} /> : null}
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FilterBar({ children, className }: FilterBarProps) {
  return <div className={cn("flex w-full items-center gap-2", className)}>{children}</div>;
}
