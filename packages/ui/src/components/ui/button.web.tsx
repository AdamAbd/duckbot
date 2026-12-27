import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/cn";
import { Slot } from "radix-ui";
import { useButtonLoading } from "../../hooks/use-button-loading";
import { ACTION_VARIANT, type ButtonProps as SharedButtonProps, type ButtonTone } from "./button.types";
import { Spinner } from "./spinner";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-control border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-primary-border bg-linear-to-b from-primary-top to-primary text-primary-foreground shadow-solid-primary hover:from-primary-top/85 hover:to-primary/85 active:from-primary active:to-primary active:shadow-none",
        outline:
          "border-border bg-raised shadow-solid-raised hover:bg-muted active:bg-accent active:shadow-none aria-expanded:bg-muted dark:hover:bg-raised-active dark:active:bg-accent dark:aria-expanded:bg-raised-active hover:text-foreground aria-expanded:text-foreground",
        secondary:
          "border-border bg-raised shadow-solid-raised hover:bg-muted active:bg-accent active:shadow-none aria-expanded:bg-muted dark:hover:bg-raised-active dark:active:bg-accent dark:aria-expanded:bg-raised-active text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "border-border bg-raised shadow-solid-raised hover:bg-muted active:bg-accent active:shadow-none aria-expanded:bg-muted dark:hover:bg-raised-active dark:active:bg-accent dark:aria-expanded:bg-raised-active text-destructive focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        danger:
          "border-destructive bg-linear-to-b from-[color-mix(in_oklch,var(--destructive),white_14%)] to-destructive text-destructive-foreground shadow-solid-primary hover:opacity-90 active:from-destructive active:shadow-none focus-visible:border-destructive/40 focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-control px-2 text-sm in-data-[slot=button-group]:rounded-control has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-control px-2.5 text-sm in-data-[slot=button-group]:rounded-control has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        action:
          "h-11 gap-1.5 px-3 disabled:border-transparent disabled:bg-track disabled:bg-none disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-control in-data-[slot=button-group]:rounded-control [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-control in-data-[slot=button-group]:rounded-control",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  } & Pick<SharedButtonProps, "loading" | "loadingLabel">;

/**
 * Both labels share one grid cell, so the button has the width of the longer one in each state.
 * The hidden loading label is CSS content: it is not in the page text.
 */
function LabelStack({ label, showing, children }: { label: string; showing: boolean; children: React.ReactNode }) {
  const row = "col-start-1 row-start-1 inline-flex items-center gap-[inherit]";
  return (
    <span
      data-reserve={label}
      className="inline-grid items-center justify-items-center gap-[inherit] after:invisible after:col-start-1 after:row-start-1 after:h-0 after:overflow-hidden after:pl-5.5 after:content-[attr(data-reserve)]"
    >
      <span className={cn(row, showing && "invisible h-0 overflow-hidden")} aria-hidden={showing || undefined}>
        {children}
      </span>
      {showing ? (
        <span className={row}>
          <Spinner aria-hidden />
          {label}
        </span>
      ) : null}
    </span>
  );
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  loading,
  loadingLabel,
  ...props
}: ButtonProps) {
  const { showing, press } = useButtonLoading(loading);
  const shared = {
    "data-slot": "button",
    "data-variant": variant,
    "data-size": size,
    className: cn(buttonVariants({ variant, size, className })),
  };
  if (asChild) return <Slot.Root {...shared} {...props} />;

  const { children, disabled, onClick, ...rest } = props;
  let content = children;
  if (size?.startsWith("icon")) content = showing ? <Spinner aria-hidden /> : children;
  else if (loadingLabel)
    content = (
      <LabelStack label={loadingLabel} showing={showing}>
        {children}
      </LabelStack>
    );
  else if (showing)
    content = (
      <>
        <Spinner aria-hidden />
        {children}
      </>
    );

  return (
    <>
      <button
        {...shared}
        {...rest}
        // A waiting button keeps the focus, so it is `aria-disabled` and not `disabled`.
        disabled={disabled && !loading}
        {...(loading ? { "aria-busy": true, "aria-disabled": true } : {})}
        {...(showing && loadingLabel && rest["aria-label"] ? { "aria-label": loadingLabel } : {})}
        onClick={(event) => {
          if (press(() => onClick?.(event))) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {content}
      </button>
      {loading === undefined ? null : (
        // Outside the button: a screen reader can hold back changes inside an `aria-busy` element.
        <span role="status" className="sr-only">
          {showing ? (loadingLabel ?? "Loading") : null}
        </span>
      )}
    </>
  );
}

/** The 44 px button of dialogs and mobile sheets. */
function ButtonAction({ tone = "primary", ...props }: Omit<ButtonProps, "variant" | "size"> & { tone?: ButtonTone }) {
  return <Button variant={ACTION_VARIANT[tone]} size="action" {...props} />;
}

export { Button, ButtonAction, buttonVariants };
