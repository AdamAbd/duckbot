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
  MenuTrigger,
  Passthrough,
} from "../../lib/rn-menu";
import { createBox } from "../../lib/rn";

/** Desktop menubar; on native each menu is a dropdown in a row. */
const Menubar = createBox("h-9 flex-row items-center gap-1 rounded-control border border-border p-1");

export {
  Menubar,
  Passthrough as MenubarPortal,
  MenuRoot as MenubarMenu,
  MenuTrigger as MenubarTrigger,
  MenuContent as MenubarContent,
  MenuGroup as MenubarGroup,
  MenuSeparator as MenubarSeparator,
  MenuLabel as MenubarLabel,
  MenuItem as MenubarItem,
  MenuShortcut as MenubarShortcut,
  MenuCheckboxItem as MenubarCheckboxItem,
  MenuRadioGroup as MenubarRadioGroup,
  MenuRadioItem as MenubarRadioItem,
  MenuSub as MenubarSub,
  MenuSubTrigger as MenubarSubTrigger,
  MenuSubContent as MenubarSubContent,
};
