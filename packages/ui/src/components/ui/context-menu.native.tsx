import { AnchorTrigger } from "../../lib/rn-popover";
import {
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  Passthrough,
} from "../../lib/rn-menu";
import type { BoxProps } from "../../lib/rn";

/** Right click on web becomes a long press on touch screens. */
function ContextMenuTrigger({ children, className }: BoxProps) {
  return (
    <AnchorTrigger mode="long-press" className={className}>
      {children}
    </AnchorTrigger>
  );
}

export {
  MenuRoot as ContextMenu,
  ContextMenuTrigger,
  MenuContent as ContextMenuContent,
  MenuItem as ContextMenuItem,
  MenuCheckboxItem as ContextMenuCheckboxItem,
  MenuRadioItem as ContextMenuRadioItem,
  MenuLabel as ContextMenuLabel,
  MenuSeparator as ContextMenuSeparator,
  MenuShortcut as ContextMenuShortcut,
  MenuGroup as ContextMenuGroup,
  Passthrough as ContextMenuPortal,
  MenuSub as ContextMenuSub,
  MenuSubContent as ContextMenuSubContent,
  MenuSubTrigger as ContextMenuSubTrigger,
  MenuRadioGroup as ContextMenuRadioGroup,
};
