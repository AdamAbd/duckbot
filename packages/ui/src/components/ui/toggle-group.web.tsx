import * as React from "react";
import { type VariantProps } from "class-variance-authority";
import type { Styled } from "../../lib/base-ui";
import { cn } from "../../lib/cn";
import { TOGGLE_KEYS, focusChecked, moveFocus } from "../../lib/roving-focus";
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";

import { toggleVariants } from "./toggle";

type Choice =
  | {
      type: "single";
      value?: string | undefined;
      defaultValue?: string | undefined;
      /** An empty value means that no item is on. */
      onValueChange?: ((value: string) => void) | undefined;
    }
  | {
      type: "multiple";
      value?: string[] | undefined;
      defaultValue?: string[] | undefined;
      onValueChange?: ((value: string[]) => void) | undefined;
    };

const toList = (value: string | string[] | undefined) => (typeof value === "string" ? (value ? [value] : []) : value);

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
    orientation?: "horizontal" | "vertical";
    single?: boolean;
  }
>({
  size: "default",
  variant: "default",
  spacing: 2,
  orientation: "horizontal",
});

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 2,
  orientation = "horizontal",
  children,
  onKeyDown,
  onFocus,
  type,
  value,
  defaultValue,
  onValueChange,
  ...props
}: Omit<Styled<ToggleGroupPrimitive.Props>, "value" | "defaultValue" | "onValueChange" | "multiple"> &
  Choice &
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
    orientation?: "horizontal" | "vertical";
  }) {
  const single = type === "single";
  return (
    <ToggleGroupPrimitive
      role={single ? "radiogroup" : "toolbar"}
      multiple={!single}
      value={toList(value)}
      defaultValue={toList(defaultValue)}
      onValueChange={(next) => {
        if (type === "single") onValueChange?.(next[0] ?? "");
        else onValueChange?.(next);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        moveFocus(event, TOGGLE_KEYS[orientation]);
      }}
      onFocus={(event) => {
        onFocus?.(event);
        focusChecked(event);
      }}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      orientation={orientation}
      style={{ "--gap": spacing } as React.CSSProperties}
      className={cn(
        "group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-control data-[size=sm]:rounded-control data-vertical:flex-col data-vertical:items-stretch",
        variant === "track" && "h-8 gap-0 bg-track p-[3px] shadow-solid-inset",
        className,
      )}
      {...props}
    >
      <ToggleGroupContext.Provider value={{ variant, size, spacing, orientation, single }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  );
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: Omit<Styled<TogglePrimitive.Props>, "render" | "value"> & { value: string } & VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext);

  return (
    <TogglePrimitive
      render={(item, { pressed }) =>
        context.single ? (
          <button {...item} type="button" role="radio" aria-checked={pressed} aria-pressed={undefined} />
        ) : (
          <button {...item} type="button" />
        )
      }
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        "shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-l-control group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-control group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-r-control group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-control group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-t",
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        (context.variant || variant) === "track" && "h-full px-3",
        className,
      )}
      {...props}
    >
      {children}
    </TogglePrimitive>
  );
}

export { ToggleGroup, ToggleGroupItem };
