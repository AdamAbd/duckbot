import { ChevronRight, Plus, Search, X } from "lucide-react";
import { Children, isValidElement, useEffect, useRef, useState } from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/cn";
import type { ListValueTone } from "../list/list.types";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Skeleton } from "../ui/skeleton";
import {
  nameRows,
  type CatalogCardProps,
  type CatalogName,
  type CatalogProps,
  type CatalogSectionProps,
} from "./catalog.types";

const TONE = {
  muted: "text-muted-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
} as const satisfies Record<ListValueTone, string>;

/**
 * Three rows that move slowly. They stop on hover (CSS), on touch, and with Reduce Motion (CSS). A screen
 * reader and the keyboard skip them: the cards and the search have the same items.
 */
function Names({ names, onPick }: { names: readonly CatalogName[]; onPick: (label: string) => void }) {
  const [touched, setTouched] = useState(false);
  return (
    <div
      aria-hidden
      data-slot="catalog-names"
      data-still={touched || undefined}
      onPointerDown={(e) => (e.pointerType === "mouse" ? undefined : setTouched(true))}
      // Without `shrink-0`, the scroll area makes the rows almost 0 px high.
      className="flex shrink-0 flex-col gap-2 overflow-hidden"
    >
      {nameRows(names).map((row) => (
        <div key={row[0]!.label} data-slot="catalog-track" className="flex w-max">
          {/* The second copy fills the space that the first one leaves. */}
          {[0, 1].map((copy) => (
            <div key={copy} className="flex shrink-0 gap-2 pr-2">
              {row.map((name) => (
                <button
                  key={name.label}
                  type="button"
                  tabIndex={-1}
                  // The names are hidden from a screen reader, so they must not take the focus.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(name.label)}
                  className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm font-medium whitespace-nowrap shadow-solid-card"
                >
                  {name.media}
                  {name.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function LoadingCatalog({ names }: { names: boolean }) {
  return (
    <div role="progressbar" aria-label="Loading" className="flex flex-col gap-6">
      {names ? (
        <div className="flex flex-col gap-2 overflow-hidden">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex gap-2">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-9 w-28 shrink-0 rounded-full" />
              ))}
            </div>
          ))}
        </div>
      ) : null}
      <div className="grid gap-x-6 gap-y-4 px-4 md:grid-cols-2 md:px-6">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="h-2.5 w-40" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Catalog({
  search,
  onSearchChange,
  searchLabel,
  showSearch = false,
  hideWideSearch = false,
  names = [],
  categories = [],
  category = null,
  onCategoryChange,
  add,
  loading = false,
  children,
}: CatalogProps) {
  const narrow = useIsMobile();
  const [opened, setOpened] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const searching = search !== "" || ((showSearch || opened) && !narrow);

  // The control that opened or closed the search is gone, and its focus with it.
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (searching ? field : openButton).current?.focus();
  }, [searching]);
  const openSearch = (text: string) => {
    moveFocus.current = !narrow;
    setOpened(true);
    onCategoryChange?.(null);
    if (text) onSearchChange(text);
  };
  const closeSearch = () => {
    moveFocus.current = true;
    setOpened(false);
    if (search) onSearchChange("");
  };

  const input = (
    <InputGroup className={cn("flex-1 rounded-full! bg-track", narrow && "h-11")}>
      <InputGroupAddon className="pl-3">
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        type="search"
        aria-label={searchLabel}
        placeholder={searchLabel}
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        className="text-sm! [&::-webkit-search-cancel-button]:hidden"
      />
    </InputGroup>
  );
  const plus = isValidElement(add) ? (
    add
  ) : add ? (
    <Button
      variant="outline"
      size="icon"
      aria-label={add.label}
      onClick={add.onAction}
      className={cn("rounded-full", narrow && "size-11")}
    >
      <Plus />
    </Button>
  ) : null;

  return (
    <div
      data-slot="catalog"
      data-toolbar={!searching && !narrow && !categories.length ? "" : undefined}
      className="group/catalog flex min-h-0 flex-1 flex-col"
    >
      <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pt-1 pb-6">
        {loading ? (
          <LoadingCatalog names={names.length > 0} />
        ) : (
          <>
            {searching || names.length === 0 ? null : <Names names={names} onPick={openSearch} />}
            {searching && !narrow && !hideWideSearch ? (
              <div className="flex items-center gap-2 px-6">
                {input}
                {showSearch ? (
                  plus
                ) : (
                  <Button variant="ghost" size="icon" aria-label="Close search" onClick={closeSearch}>
                    <X />
                  </Button>
                )}
              </div>
            ) : null}
            {searching || (narrow && categories.length === 0) ? null : (
              <div className="flex items-center gap-2 px-4 md:px-6">
                <div
                  role="group"
                  aria-label="Categories"
                  className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 [scrollbar-width:none]"
                >
                  {categories.length === 0
                    ? null
                    : [{ id: null, label: "All" }, ...categories].map((c) => (
                        <Button
                          key={c.label}
                          variant="ghost"
                          size="sm"
                          aria-pressed={category === c.id}
                          onClick={() => onCategoryChange?.(c.id)}
                          className={cn(
                            "h-8 rounded-full px-3 text-muted-foreground",
                            category === c.id && "bg-muted text-foreground",
                          )}
                        >
                          {c.label}
                        </Button>
                      ))}
                </div>
                {narrow ? null : (
                  <>
                    <Button
                      ref={openButton}
                      variant="outline"
                      size="icon"
                      aria-label={searchLabel}
                      onClick={() => openSearch("")}
                      className="rounded-full"
                    >
                      <Search />
                    </Button>
                    {plus}
                  </>
                )}
              </div>
            )}
            <div className="flex flex-col gap-6 px-4 md:px-6">{children}</div>
          </>
        )}
      </div>
      {narrow ? (
        <div className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {input}
          {plus}
        </div>
      ) : null}
    </div>
  );
}

export function CatalogSection({ title, children, warning, inlineHeading }: CatalogSectionProps) {
  return (
    <section className="flex flex-col gap-1">
      <h3
        className={cn(
          "text-sm font-medium",
          inlineHeading &&
            "relative w-fit group-data-[toolbar]/catalog:-mt-14 group-data-[toolbar]/catalog:flex group-data-[toolbar]/catalog:h-8 group-data-[toolbar]/catalog:items-center",
          warning ? "text-warning" : "text-foreground",
        )}
      >
        {title}
      </h3>
      <div
        role="list"
        className="grid gap-x-6 *:border-divider max-md:[&>*:nth-child(n+2)]:border-t md:grid-cols-2 md:[&>*:nth-child(n+3)]:border-t"
      >
        {Children.toArray(children).map((card, i) => (
          <div role="listitem" key={i} className="min-w-0">
            {card}
          </div>
        ))}
      </div>
    </section>
  );
}

export function CatalogCard({
  media,
  title,
  description,
  tone = "muted",
  action,
  onSelect,
  "data-testid": testId,
}: CatalogCardProps) {
  const inner = (
    <>
      {media === undefined ? null : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card shadow-solid-card">
          {media}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col text-left text-sm">
        <span className="wrap-anywhere font-medium text-foreground">{title}</span>
        {description ? <span className={cn("line-clamp-2", TONE[tone])}>{description}</span> : null}
      </span>
      {onSelect && !action ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
    </>
  );
  const row = "flex h-full w-full items-center gap-3 py-3";
  const button = "focus-line rounded-control hover:bg-muted/50 focus-visible:ring-inset active:bg-muted";
  if (onSelect && !action)
    return (
      <button type="button" data-testid={testId} onClick={onSelect} className={cn(row, button)}>
        {inner}
      </button>
    );
  return (
    <div data-testid={testId} className={onSelect ? "flex h-full w-full items-center gap-3" : row}>
      {onSelect ? (
        <button type="button" onClick={onSelect} className={cn("flex min-w-0 flex-1 items-center gap-3 py-3", button)}>
          {inner}
        </button>
      ) : (
        inner
      )}
      {action}
    </div>
  );
}

/** Picture cards share the width on desktop. A narrow window scrolls the cards sideways. */
export function CatalogStrip({ children }: Pick<CatalogProps, "children">) {
  return <div className="flex gap-3 overflow-x-auto pb-0.5 [scrollbar-width:none] md:overflow-visible">{children}</div>;
}
