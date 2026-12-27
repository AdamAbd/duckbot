import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../../lib/cn";
import { EMOJI_FONT, loadEmojis, pickerGroups, type EmojiGroup } from "../../lib/emojis";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import type { EmojiPickerProps } from "./emoji-picker.types";

const COLUMNS = 7;

/** All emojis with a search. One Tab stop for the grid; the arrow keys move in it. */
export function EmojiPicker({
  recent,
  selected,
  onPick,
  autoFocus,
  className,
}: EmojiPickerProps & {
  /** Focus the search. Not in a drawer, because the keyboard then covers the emojis. */
  autoFocus?: boolean;
}) {
  const [groups, setGroups] = useState<EmojiGroup[] | "failed" | null>(null);
  const [query, setQuery] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let open = true;
    loadEmojis().then(
      (loaded) => open && setGroups(loaded),
      () => open && setGroups("failed"),
    );
    return () => {
      open = false;
    };
  }, []);
  const shown = useMemo(
    () => (Array.isArray(groups) ? pickerGroups(groups, query, recent) : []),
    [groups, query, recent],
  );

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const button = (event.target as HTMLElement).closest("button");
    if (!button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const next = neighbour(event.currentTarget, button, event.key);
    if (next === undefined) return;
    event.preventDefault();
    (next ?? search.current)?.focus();
  };

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          ref={search}
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            const first = grid.current?.querySelector("button");
            if (!first || event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              first.focus();
            } else if (event.key === "Enter" && query.trim()) {
              event.preventDefault();
              first.click();
            }
          }}
          placeholder="Search emojis"
          aria-label="Search emojis"
          autoComplete="off"
        />
      </InputGroup>
      <div
        ref={grid}
        role="group"
        aria-label="Emojis"
        onKeyDown={onGridKey}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {shown.map((group, index) => (
          <section
            key={group.label}
            aria-label={group.label}
            style={{ containIntrinsicSize: `auto ${36 + Math.ceil(group.emojis.length / COLUMNS) * 38}px` }}
            className="[content-visibility:auto]"
          >
            <h3 className="px-1.5 pt-2 pb-1 text-sm text-muted-foreground">{group.label}</h3>
            <div className="grid grid-cols-7">
              {group.emojis.map(({ emoji, name }, at) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={emoji === selected}
                  tabIndex={index === 0 && at === 0 ? 0 : -1}
                  onClick={() => onPick(emoji)}
                  className={cn(
                    "focus-line flex h-9.5 items-center justify-center rounded-control text-[22px] leading-none outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset aria-pressed:bg-accent",
                    EMOJI_FONT,
                  )}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </section>
        ))}
        {shown.length === 0 ? (
          <p role="status" className="px-1.5 py-6 text-center text-sm text-muted-foreground">
            {groups === "failed" ? "Couldn't load the emojis. Try again." : groups ? "No emojis found" : "Loading…"}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The button that a key goes to. `null`: up from the first row. `undefined`: not a key of the grid. */
function neighbour(grid: HTMLElement, button: HTMLElement, key: string): HTMLElement | null | undefined {
  const all = [...grid.querySelectorAll<HTMLElement>("button")];
  const at = all.indexOf(button);
  if (key === "ArrowRight") return all[at + 1] ?? button;
  if (key === "ArrowLeft") return all[at - 1] ?? null;
  if (key === "Home") return all[0];
  if (key === "End") return all.at(-1);
  if (key !== "ArrowDown" && key !== "ArrowUp") return undefined;
  const sections = [...grid.querySelectorAll("section")].map((s) => [...s.querySelectorAll<HTMLElement>("button")]);
  const section = sections.findIndex((s) => s.includes(button));
  const own = sections[section]!;
  const index = own.indexOf(button);
  const column = index % COLUMNS;
  if (key === "ArrowDown") {
    if (own[index + COLUMNS]) return own[index + COLUMNS];
    // The last row can be short.
    if (index - column + COLUMNS < own.length) return own.at(-1);
    const next = sections[section + 1];
    return next ? (next[column] ?? next.at(-1)) : button;
  }
  if (own[index - COLUMNS]) return own[index - COLUMNS];
  const before = sections[section - 1];
  if (!before) return null;
  const lastRow = before.length - 1 - ((before.length - 1) % COLUMNS);
  return before[lastRow + column] ?? before.at(-1);
}
