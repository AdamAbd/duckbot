import { ListFilter } from "lucide-react";
import { Fragment } from "react";
import { DuckAvatar } from "../brand/duck-avatar";
import { buttonVariants } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import type { FilterMenuProps } from "./filter-menu.types";

export function FilterMenu({ label, groups, wide }: FilterMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={label} className={buttonVariants({ variant: "ghost", size: "icon" })}>
        <ListFilter />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={wide ? "w-72 max-w-(--available-width) rounded-2xl!" : "w-[200px]"}>
        {groups.map((group, i) => (
          <Fragment key={group.label}>
            {i > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            <DropdownMenuRadioGroup aria-label={group.label} value={group.value} onValueChange={group.onValueChange}>
              {group.options.map((o) => (
                <DropdownMenuRadioItem key={o.value} value={o.value}>
                  {o.character ? <DuckAvatar character={o.character} size={16} /> : null}
                  <span className="truncate">{o.label}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
