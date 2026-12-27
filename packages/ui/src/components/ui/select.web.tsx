import * as React from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { ChevronDownIcon, CheckIcon, ChevronUpIcon } from "lucide-react";
import { COLLISION, type Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { useLayerContainer } from "../../lib/layers";

interface Item {
  value: string;
  label: React.ReactNode;
}

/**
 * The items in the content. Base UI needs them to show the label of the value while the list is closed.
 * It does not find an item that another component returns.
 */
function findItems(children: React.ReactNode): Item[] {
  return React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement<{ value?: string; children?: React.ReactNode }>(child)) return [];
    const { value, children: label } = child.props;
    return child.type === SelectItem && value !== undefined ? [{ value, label }] : findItems(label);
  });
}

type SelectProps = Omit<
  SelectPrimitive.Root.Props<string>,
  "children" | "items" | "multiple" | "value" | "defaultValue" | "onValueChange" | "inputRef"
> & {
  children?: React.ReactNode;
  /** An empty value shows the placeholder. */
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
};

function Select({ children, value, defaultValue, onValueChange, ...props }: SelectProps) {
  const [ownValue, setOwnValue] = React.useState(defaultValue);
  const current = value ?? ownValue ?? "";
  const change = (next: string) => {
    setOwnValue(next);
    onValueChange?.(next);
  };
  // Base UI does not follow the reset of a form.
  const input = React.useRef<HTMLInputElement>(null);
  const initial = React.useRef(current);
  const onReset = React.useRef(() => {});
  React.useLayoutEffect(() => {
    onReset.current = () => {
      if (current !== initial.current) change(initial.current);
    };
  });
  React.useEffect(() => {
    const form = input.current?.form;
    const reset = () => onReset.current();
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  return (
    <SelectPrimitive.Root
      items={findItems(children)}
      value={current || null}
      onValueChange={(next) => {
        if (next !== null) change(next);
      }}
      inputRef={input}
      {...props}
    >
      {children}
    </SelectPrimitive.Root>
  );
}

function SelectGroup({ className, ...props }: Styled<SelectPrimitive.Group.Props>) {
  return <SelectPrimitive.Group data-slot="select-group" className={cn("scroll-my-1 p-1", className)} {...props} />;
}

function SelectValue({ ...props }: SelectPrimitive.Value.Props) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: Styled<SelectPrimitive.Trigger.Props> & {
  size?: "sm" | "default";
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "focus-line flex w-fit items-center justify-between gap-1.5 rounded-control border border-input bg-raised py-2 pr-2 pl-2.5 text-sm whitespace-nowrap shadow-solid-raised transition-colors outline-none select-none enabled:hover:bg-muted enabled:active:bg-accent enabled:active:shadow-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-control *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:enabled:hover:bg-raised-active dark:enabled:active:bg-accent dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  position = "item-aligned",
  align = "center",
  ...props
}: Styled<SelectPrimitive.Popup.Props> &
  Pick<SelectPrimitive.Positioner.Props, "align"> & { position?: "item-aligned" | "popper" }) {
  const aligned = position === "item-aligned";
  return (
    <SelectPrimitive.Portal container={useLayerContainer()}>
      <SelectPrimitive.Positioner
        alignItemWithTrigger={aligned}
        align={align}
        sideOffset={aligned ? 0 : 4}
        collisionPadding={10}
        collisionAvoidance={COLLISION}
        className="isolate z-50 outline-none"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          data-align-trigger={aligned}
          className={cn(
            "relative flex max-h-(--available-height) min-w-[max(var(--anchor-width),--spacing(36))] origin-(--transform-origin) flex-col overflow-hidden rounded-surface bg-popover text-popover-foreground shadow-solid-menu ring-1 ring-border outline-hidden duration-100 data-[side=none]:max-h-none data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        >
          <SelectScrollUpButton />
          <SelectPrimitive.List className="no-scrollbar min-h-0 overflow-x-hidden overflow-y-auto">
            {children}
          </SelectPrimitive.List>
          <SelectScrollDownButton />
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

function SelectLabel({ className, ...props }: Styled<SelectPrimitive.GroupLabel.Props>) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-1.5 py-1 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function SelectItem({ className, children, ...props }: Styled<SelectPrimitive.Item.Props>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex w-full cursor-default items-center gap-1.5 rounded-control py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="pointer-events-none" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText render={<span />}>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}

function SelectSeparator({ className, ...props }: Styled<SelectPrimitive.Separator.Props>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  );
}

function SelectScrollUpButton({ className, ...props }: Styled<SelectPrimitive.ScrollUpArrow.Props>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "absolute top-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <ChevronUpIcon />
    </SelectPrimitive.ScrollUpArrow>
  );
}

function SelectScrollDownButton({ className, ...props }: Styled<SelectPrimitive.ScrollDownArrow.Props>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "absolute bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <ChevronDownIcon />
    </SelectPrimitive.ScrollDownArrow>
  );
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
