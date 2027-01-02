import { cn } from "../../lib/cn";
import { Fragment, useId } from "react";
import { DuckAvatar } from "../brand/duck-avatar";
import { ListCard, ListRow, SectionHeader } from "../list/list";
import { CountBadge } from "../ui/count-badge";
import { FieldLegend, FieldSet } from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import type {
  ChoiceSectionProps,
  FilterSelectProps,
  GroupHeaderProps,
  ListSectionProps,
  PageHeaderProps,
} from "./page.types";

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header data-slot="page-header" className={cn("flex w-full items-start justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        {title ? <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1> : null}
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function GroupHeader({ label, meta, count, size = "default", action, className }: GroupHeaderProps) {
  const large = size === "lg";
  return (
    <div
      data-slot="group-header"
      className={cn("flex w-full gap-2 text-sm", large ? "items-center" : "items-baseline", className)}
    >
      <h2 className={cn("text-foreground", large ? "text-lg font-semibold" : "font-medium")}>{label}</h2>
      {count ? <CountBadge count={count} /> : null}
      {meta ? <span className="text-muted-foreground">{meta}</span> : null}
      {action ? <span className="ml-auto">{action}</span> : null}
    </div>
  );
}

/** Section Header + one List Card. */
export function ListSection({ legend, action, items, children, className }: ListSectionProps) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={legend ? id : undefined}
      data-slot="list-section"
      className={cn("flex w-full flex-col gap-2", className)}
    >
      {legend ? <SectionHeader id={id} title={legend} action={action} /> : null}
      {children ? (
        <div className="overflow-hidden rounded-surface border border-border bg-card shadow-solid-card">{children}</div>
      ) : (
        <ListCard>
          {items?.map(({ id: key, ...row }) => (
            <ListRow key={key} {...row} />
          ))}
        </ListCard>
      )}
    </div>
  );
}

export function ChoiceSection({
  layout,
  legend,
  action,
  options,
  value,
  onValueChange,
  className,
}: ChoiceSectionProps) {
  const rows = layout === "rows";
  return (
    <FieldSet data-slot="choice-section" className={cn("w-full gap-1.5", className)}>
      <FieldLegend className={action ? "sr-only" : cn("mb-0 text-sm font-medium", rows && "mb-2")}>
        {legend}
      </FieldLegend>
      {/* A browser gives a `legend` its own row, so with a button the title that shows is a separate text. */}
      {action ? (
        <div className="flex items-center justify-between gap-2">
          <span aria-hidden className="text-sm font-medium">
            {legend}
          </span>
          {action}
        </div>
      ) : null}
      <RadioGroup
        value={value}
        onValueChange={onValueChange}
        className={
          rows ? "gap-0 overflow-hidden rounded-surface border border-border bg-card shadow-solid-card" : "gap-2"
        }
      >
        {options.map((o, i) => (
          <Fragment key={o.value}>
            {rows && i > 0 ? <div aria-hidden className="mx-3.5 h-px bg-divider" /> : null}
            <label
              className={cn(
                "flex min-w-0 cursor-pointer text-sm has-disabled:cursor-not-allowed has-disabled:opacity-50",
                rows
                  ? "min-h-[50px] items-center gap-3 px-3.5 py-[11px] hover:bg-muted/50"
                  : "gap-2 rounded-surface border border-border bg-card shadow-solid-card p-3",
                !rows && (layout ? "items-center py-2.5" : "items-start"),
              )}
            >
              {o.icon ? (
                <span
                  className={cn(
                    "flex shrink-0 items-center justify-center",
                    !rows && "size-4 [&_svg]:size-4",
                    !layout && "mt-0.5",
                  )}
                >
                  {o.icon}
                </span>
              ) : null}
              <span className={cn("flex min-w-0 flex-1 flex-col", layout ? "wrap-anywhere" : "gap-1")}>
                <span className="font-medium">{o.title}</span>
                {o.description ? <span className="text-muted-foreground">{o.description}</span> : null}
              </span>
              <RadioGroupItem value={o.value} disabled={o.disabled} aria-label={o.title} className="self-center" />
            </label>
            {o.after}
          </Fragment>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}

export function FilterSelect({
  plain,
  options,
  value,
  onValueChange,
  label,
  className,
  compactMenu,
}: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        size="sm"
        aria-label={label}
        className={cn(
          plain
            ? "ml-auto min-w-0 h-5! rounded-sm! border-0 bg-transparent p-0 shadow-none max-md:h-11! max-md:min-w-12 justify-end [&>svg]:hidden"
            : "w-auto",
          className,
        )}
      >
        {plain ? (
          <span className="truncate">{options.find((option) => option.value === value)?.label}</span>
        ) : (
          <SelectValue />
        )}
      </SelectTrigger>
      <SelectContent
        position="popper"
        align={compactMenu || plain ? "end" : "start"}
        className={
          compactMenu ? "w-40 min-w-40 rounded-[14px]! border border-border p-1 ring-0" : "w-[200px] min-w-[200px]"
        }
      >
        {options.map((o) => (
          <SelectItem
            key={o.value}
            value={o.value}
            className={compactMenu ? "h-8 rounded-[10px]! pl-2.5 aria-selected:bg-track" : undefined}
          >
            {o.character ? <DuckAvatar character={o.character} size={16} /> : null}
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
