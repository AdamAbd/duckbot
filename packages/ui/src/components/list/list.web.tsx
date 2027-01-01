import { ChevronRight } from "lucide-react";
import { Children } from "react";
import { cn } from "../../lib/cn";
import { Spinner } from "../ui/spinner";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "../ui/item";
import type { ListCardProps, ListRowProps, ListValueTone, SectionHeaderProps } from "./list.types";

const VALUE_TONE = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
} as const satisfies Record<ListValueTone, string>;

export function ListRow({
  media,
  title,
  description,
  value,
  valueTone = "muted",
  actions,
  chevron = false,
  onSelect,
  actionLabel,
  loading = false,
  loadingLabel = "Loading…",
  className,
}: ListRowProps) {
  // With nothing but the arrow at the right, a long name is cut and the arrow stays on its line.
  const cut = !value && !actions;
  const inner = (
    <>
      {loading || media ? (
        // Item puts the icon beside the first line. Figma has it in the middle of the row, as on native.
        <ItemMedia className="group-has-data-[slot=item-description]/item:translate-y-0 group-has-data-[slot=item-description]/item:self-center">
          {loading ? <Spinner aria-hidden /> : media}
        </ItemMedia>
      ) : null}
      <ItemContent className={cn("gap-0", cut && "min-w-0")}>
        <ItemTitle className={cn("leading-5", cut && "max-w-full")}>{loading ? loadingLabel : title}</ItemTitle>
        {description ? <ItemDescription className="leading-5">{description}</ItemDescription> : null}
      </ItemContent>
      {value || actions || chevron ? (
        <ItemActions className="max-w-full">
          {value ? (
            <span className={cn("flex min-w-0 items-center gap-1 text-sm", VALUE_TONE[valueTone])}>
              {typeof value === "string" ? <span className="truncate">{value}</span> : value}
            </span>
          ) : null}
          {actions}
          {chevron ? <ChevronRight className="size-4 shrink-0" aria-hidden /> : null}
        </ItemActions>
      ) : null}
    </>
  );
  const classes = cn("min-h-12 gap-3 rounded-none border-0 px-3.5 py-[11px]", className);
  if (!onSelect) return <Item className={classes}>{inner}</Item>;
  return (
    <Item
      className={classes}
      render={
        <button
          type="button"
          disabled={loading}
          aria-busy={loading || undefined}
          aria-label={loading ? loadingLabel : actionLabel}
          onClick={onSelect}
          className="focus-line text-left hover:bg-muted/50 focus-visible:ring-inset active:bg-muted"
        />
      }
    >
      {inner}
    </Item>
  );
}

export function ListCard({ children, className }: ListCardProps) {
  return (
    <div
      role="list"
      data-slot="list-card"
      className={cn(
        "w-full overflow-hidden rounded-surface border border-border bg-card text-card-foreground shadow-solid-card",
        className,
      )}
    >
      {Children.toArray(children).map((row, i) => (
        <div role="listitem" key={i}>
          {i > 0 ? <div data-slot="list-line" className="mx-3.5 h-px bg-divider" /> : null}
          {row}
        </div>
      ))}
    </div>
  );
}

export function SectionHeader({ title, count, action, id, className }: SectionHeaderProps) {
  return (
    <div
      data-slot="section-header"
      className={cn("flex w-full flex-wrap items-center justify-between gap-x-2", className)}
    >
      <h3 id={id} className="min-w-0 text-sm font-medium text-foreground">
        {title}
        {count === undefined ? null : <span className="font-normal text-muted-foreground">{` ${count}`}</span>}
      </h3>
      {action}
    </div>
  );
}
