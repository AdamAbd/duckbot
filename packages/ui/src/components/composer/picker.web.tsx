import { FileText, Image } from "lucide-react";
import { cn } from "../../lib/cn";
import { AppLogo } from "../brand/app-logo";
import { DuckAvatar } from "../brand/duck-avatar";
import type { PickerItem, PickerProps } from "./picker.types";

/**
 * Composer picker (Mention `@` / Skill `/`): same width as the Composer (640), anchored 8 px above it.
 * Keyboard focus stays in the editor; the Composer moves `activeIndex`.
 */
export function Picker({ items, activeIndex, onPick, onHover, emptyLabel = "No matches", className }: PickerProps) {
  const groups: { name: string; rows: { item: PickerItem; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const group = groups.find((g) => g.name === item.group) ?? groups[groups.push({ name: item.group, rows: [] }) - 1]!;
    group.rows.push({ item, index });
  });
  return (
    <div
      data-slot="composer-picker"
      role="listbox"
      className={cn(
        "flex max-h-72 w-full flex-col overflow-y-auto rounded-surface border border-alpha-foreground-10 bg-popover p-1 text-sm text-popover-foreground shadow-md",
        className,
      )}
    >
      {items.length === 0 ? <div className="px-2 py-1.5 text-muted-foreground">{emptyLabel}</div> : null}
      {groups.map((group) => (
        <div key={group.name} role="group" aria-label={group.name} className="flex flex-col">
          <div className="px-2 py-1.5 text-muted-foreground">{group.name}</div>
          {group.rows.map(({ item, index }) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              data-active={index === activeIndex || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => onHover?.(index)}
              onClick={() => onPick(item)}
              className="flex h-8 w-full items-center gap-2 rounded-control px-2 text-left outline-none data-active:bg-accent"
            >
              {item.character ? <DuckAvatar character={item.character} size={16} /> : null}
              {item.logo ? <AppLogo app={item.logo} /> : null}
              {item.file === "image" ? <Image className="size-4 shrink-0" aria-hidden /> : null}
              {item.file === "file" ? <FileText className="size-4 shrink-0" aria-hidden /> : null}
              {/* A file name can be long. The names of Bots, Apps and Skills are short. */}
              <span className={cn("text-foreground", item.file ? "min-w-0 truncate" : "shrink-0")}>{item.label}</span>
              {item.description ? (
                <span className={cn("text-muted-foreground", item.file ? "shrink-0" : "min-w-0 truncate")}>
                  {item.description}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
