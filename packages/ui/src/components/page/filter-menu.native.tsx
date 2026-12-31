import { ListFilter } from "lucide-react-native";
import { Fragment } from "react";
import { ScrollView } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.native";
import type { FilterMenuProps } from "./filter-menu.types";

export function FilterMenu({ label, groups }: FilterMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <Button variant="ghost" size="icon" className="size-10" aria-label={label}>
          <Icon as={ListFilter} className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[240px]">
        {/* A User can have any number of Bots. */}
        <ScrollView className="max-h-[480px]">
          {groups.map((group, i) => (
            <Fragment key={group.label}>
              {i > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={group.value} onValueChange={group.onValueChange}>
                {group.options.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {o.character ? <DuckAvatar character={o.character} size={16} /> : null}
                    <Text numberOfLines={1} className="shrink">
                      {o.label}
                    </Text>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </Fragment>
          ))}
        </ScrollView>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
