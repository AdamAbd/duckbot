import { Copy, Ellipsis, ListChecks, Pencil, RefreshCw, TextCursor, X, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent,
} from "react";
import { cn } from "../../lib/cn";
import { messageParts, partAt, readPart, readSelection } from "../../lib/message-parts";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import type {
  MessageAction,
  MessageActionId,
  MessageActionPlace,
  MessageActionsProps,
  MessagePart,
  MessageSelectionProps,
} from "./message-actions.types";

const ICONS: Record<MessageActionId, LucideIcon> = {
  copy: Copy,
  "copy-part": TextCursor,
  "select-text": TextCursor,
  edit: Pencil,
  steps: ListChecks,
  retry: RefreshCw,
};

const HOLD_MS = 450;
/** A finger that moves more than this scrolls the thread. */
const HOLD_SLOP = 10;
/** The pointer can cross other paragraphs on its way to the bar. */
const PART_REST_MS = 120;
const LIFTED_HEIGHT = 300;
const ROW_HEIGHT = 44;

const inPlace = (actions: readonly MessageAction[], place: MessageActionPlace) =>
  actions.filter((action) => action.places.includes(place));

/**
 * The bubble with its actions: a bar beside it on hover and keyboard focus, and a menu after press and hold. The bar
 * is outside the flow, so the thread does not move. The bar is not in the page until it shows, because a thread is long.
 */
export function MessageActions({ sender, actions, children, className }: MessageActionsProps) {
  const root = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const [part, setPart] = useState<HTMLElement | null>(null);
  /** The User selected the part with the arrow keys, so its mark shows before the menu opens. */
  const [picked, setPicked] = useState(false);
  const [lifted, setLifted] = useState<DOMRect | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const touched = useRef(false);
  const keepFocus = useRef(true);

  const bar = inPlace(actions, "bar");
  const more = inPlace(actions, "more");
  const touch = inPlace(actions, "touch");
  const canPick = more.some((action) => action.id === "copy-part");
  // Beside the bubble. When the column has no room there, as far out as the column permits.
  const barWidth = (bar.length + (more.length > 0 ? 1 : 0)) * 30 + 16;
  const beside = `min(100%, calc(100cqw - ${barWidth}px))`;
  const active = actions.length > 0 && (hovered || focused || menu);

  useEffect(() => {
    if (!part || !canPick || !(menu || picked)) return;
    part.setAttribute("data-marked", "");
    return () => part.removeAttribute("data-marked");
  }, [part, canPick, menu, picked]);

  const stopHold = () => {
    clearTimeout(hold.current?.timer);
    hold.current = null;
  };
  useEffect(
    () => () => {
      clearTimeout(rest.current);
      clearTimeout(hold.current?.timer);
    },
    [],
  );

  /** React also sends the events of the menus here, which are not inside this element. */
  const own = (event: SyntheticEvent) => Boolean(root.current?.contains(event.target as Node));

  const markUnder = (target: EventTarget | null) => {
    clearTimeout(rest.current);
    const next = bubble.current && partAt(bubble.current, target);
    if (!next || next === part) return;
    if (!part?.isConnected) setPart(next);
    else rest.current = setTimeout(() => setPart(next), PART_REST_MS);
  };

  const openMenu = (open: boolean) => {
    clearTimeout(rest.current);
    setMenu(open);
    if (open) {
      keepFocus.current = true;
      if (!part?.isConnected && bubble.current) setPart(messageParts(bubble.current)[0] ?? null);
      return;
    }
    // The pointer was on the menu, which is gone now. The focus goes back to the button, so the bar stays for it.
    setHovered(false);
    setPicked(false);
    if (keepFocus.current) setFocused(true);
  };

  const run = (action: MessageAction) => {
    if (action.movesFocus) keepFocus.current = false;
    if (action.id !== "copy-part") return action.onAction?.();
    if (part?.isConnected) action.onAction?.(readPart(part));
  };

  const pickNext = (step: 1 | -1) => {
    const parts = bubble.current ? messageParts(bubble.current) : [];
    if (parts.length < 2) return false;
    const at = picked && part ? parts.indexOf(part) : -1;
    const next = at < 0 ? (step > 0 ? 0 : parts.length - 1) : Math.min(parts.length - 1, Math.max(0, at + step));
    setPart(parts[next]!);
    setPicked(true);
    parts[next]!.scrollIntoView?.({ block: "nearest" });
    return true;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Only the message itself: a link or a button in it keeps its own keys.
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
    // After a click on the message, the arrows scroll the thread, and with Shift they change the selection.
    if (canPick && focused && !event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      if (pickNext(event.key === "ArrowDown" ? 1 : -1)) event.preventDefault();
      return;
    }
    const action = actions.find((a) => a.shortcut === event.key.toLowerCase());
    if (!action || event.repeat) return;
    event.preventDefault();
    action.onAction?.();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!own(event)) return;
    touched.current = event.pointerType === "touch";
    stopHold();
    if (!touched.current || touch.length === 0) return;
    const timer = setTimeout(() => {
      hold.current = null;
      if (bubble.current) setLifted(bubble.current.getBoundingClientRect());
    }, HOLD_MS);
    hold.current = { timer, x: event.clientX, y: event.clientY };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!own(event)) return;
    if (event.pointerType !== "touch") return setHovered(true);
    const from = hold.current;
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > HOLD_SLOP) stopHold();
  };

  return (
    <div
      ref={root}
      data-slot="message-actions"
      role="group"
      aria-label={sender === "bot" ? "Reply" : "Your message"}
      aria-keyshortcuts={actions.flatMap((a) => (a.shortcut ? [a.shortcut.toUpperCase()] : [])).join(" ") || undefined}
      tabIndex={actions.length > 0 ? 0 : undefined}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        // A press with the pointer also gives the focus. Then hover decides.
        if (own(event) && (event.target as HTMLElement).matches(":focus-visible")) setFocused(true);
      }}
      onBlur={(event) => {
        // The window can lose the focus while the control keeps it. The bar must be there after the return.
        if (root.current?.contains(event.relatedTarget as Node | null)) return;
        if (event.relatedTarget === null && own(event) && document.activeElement === event.target) return;
        setFocused(false);
        setPicked(false);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopHold}
      onPointerCancel={stopHold}
      onPointerLeave={() => {
        clearTimeout(rest.current);
        stopHold();
        setHovered(false);
      }}
      onContextMenu={(event) => {
        // The browser menu of a long press covers the message menu.
        if (own(event) && touched.current && touch.length > 0) event.preventDefault();
      }}
      className={cn(
        "relative w-fit max-w-full min-w-0 outline-none pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
        "[&:focus-visible_[data-slot=bubble-content]]:shadow-[inset_0_0_0_2px_var(--ring)]",
        "[&_[data-marked]]:rounded-control [&_[data-marked]]:bg-[color-mix(in_oklab,currentColor_12%,transparent)] [&_[data-marked]]:shadow-[0_0_0_6px_color-mix(in_oklab,currentColor_12%,transparent)]",
        className,
      )}
    >
      <div
        ref={bubble}
        className={lifted ? "opacity-0" : undefined}
        onPointerOver={(e) => e.pointerType !== "touch" && canPick && !menu && markUnder(e.target)}
      >
        {children}
      </div>
      {active ? (
        <div
          data-slot="message-actions-bar"
          data-side={sender === "bot" ? "right" : "left"}
          style={sender === "bot" ? { left: beside } : { right: beside }}
          // The pointer crossed other paragraphs on its way here.
          onPointerEnter={() => clearTimeout(rest.current)}
          className={cn("absolute inset-y-0 z-10 flex select-none", sender === "bot" ? "pl-2" : "pr-2")}
        >
          <TooltipProvider delayDuration={400}>
            <div
              role="toolbar"
              aria-label="Message actions"
              // Sticky: a message can be higher than the window.
              className="sticky top-2 bottom-2 my-auto flex h-9 items-center gap-0.5 rounded-surface border border-border bg-popover p-1 shadow-solid-raised"
            >
              {bar.map((action) => {
                const Icon = ICONS[action.id];
                return (
                  <Tooltip key={action.id}>
                    <TooltipTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label={action.label} onClick={() => run(action)} />
                      }
                    >
                      <Icon />
                    </TooltipTrigger>
                    <TooltipContent>{action.label}</TooltipContent>
                  </Tooltip>
                );
              })}
              {more.length > 0 ? (
                <DropdownMenu open={menu} onOpenChange={openMenu}>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}>
                    <Ellipsis />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side={sender === "bot" ? "right" : "left"}
                    sideOffset={8}
                    finalFocus={() => keepFocus.current}
                    className="w-50"
                  >
                    {more.map((action) => {
                      const Icon = ICONS[action.id];
                      return (
                        <DropdownMenuItem key={action.id} className="h-8 gap-2 px-2" onSelect={() => run(action)}>
                          <Icon />
                          {action.label}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </TooltipProvider>
        </div>
      ) : null}
      {lifted ? (
        <LiftedMessage sender={sender} rect={lifted} actions={actions} onClose={() => setLifted(null)}>
          {children}
        </LiftedMessage>
      ) : null}
    </div>
  );
}

/** Press and hold: the message above a dim page, with its menu below. `Select text` changes the same view. */
function LiftedMessage({
  sender,
  rect,
  actions,
  onClose,
  children,
}: MessageActionsProps & { rect: DOMRect; onClose: () => void }) {
  const [selecting, setSelecting] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const selected = useRef<MessagePart | undefined>(undefined);
  const pressed = useRef(false);
  const rows = inPlace(actions, selecting ? "selection" : "touch");
  const long = rect.height > LIFTED_HEIGHT;

  useLayoutEffect(() => {
    if (!selecting || !text.current) return;
    const read = () => {
      const now = readSelection();
      if (now && text.current?.contains(now.range.commonAncestorContainer)) selected.current = now.part;
    };
    document.addEventListener("selectionchange", read);
    document.getSelection()?.selectAllChildren(text.current);
    read();
    return () => document.removeEventListener("selectionchange", read);
  }, [selecting]);

  const height = Math.min(rect.height, LIFTED_HEIGHT) + 16 + rows.length * ROW_HEIGHT;
  const top = selecting ? 72 : Math.max(16, Math.min(rect.top, window.innerHeight - height - 16));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="inset-0 block h-dvh max-w-none translate-none rounded-none bg-transparent p-0 shadow-none ring-0 sm:max-w-none"
        // The finger that opened the menu is still down, so only a new press closes it.
        onPointerDown={(event) => {
          pressed.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          if (pressed.current && event.target === event.currentTarget) onClose();
        }}
      >
        <DialogTitle className="sr-only">Message actions</DialogTitle>
        {selecting ? (
          <Button
            variant="outline"
            aria-label="Close"
            className="absolute top-4 right-4 size-11 rounded-full"
            onClick={onClose}
          >
            <X />
          </Button>
        ) : null}
        <div
          className={cn("absolute flex flex-col gap-2", sender === "bot" ? "items-start" : "items-end")}
          style={{ top, ...(sender === "bot" ? { left: rect.left } : { right: window.innerWidth - rect.right }) }}
        >
          <div
            ref={text}
            data-slot="lifted-message"
            style={{ width: rect.width, ...(selecting ? {} : { maxHeight: LIFTED_HEIGHT }) }}
            className={cn(
              "relative rounded-bubble",
              selecting ? "max-h-[60dvh] overflow-y-auto select-text" : "overflow-hidden",
            )}
          >
            {children}
            {long && !selecting ? (
              <div
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t to-transparent",
                  sender === "bot" ? "from-secondary" : "from-primary",
                )}
              />
            ) : null}
          </div>
          <div className="w-55 rounded-surface bg-popover p-1 shadow-solid-menu ring-1 ring-border">
            {rows.map((action) => {
              const Icon = ICONS[action.id];
              return (
                <button
                  key={action.id}
                  type="button"
                  className="focus-line flex h-11 w-full items-center gap-3 rounded-control px-3 text-sm font-medium outline-none focus-visible:bg-accent active:bg-accent [&_svg]:size-4"
                  // The press must not clear the selected words.
                  onPointerDown={(event) => selecting && event.preventDefault()}
                  onClick={() => {
                    if (action.id === "select-text") return setSelecting(true);
                    action.onAction?.(selecting ? selected.current : undefined);
                    onClose();
                  }}
                >
                  <Icon />
                  {action.label}
                </button>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const BUBBLE = '[data-slot="bubble-content"]';
const SELECTION_BAR_HEIGHT = 36;

/** Puts a small bar above the words that the User selects in the messages. */
export function MessageSelection({ actions, children, className }: MessageSelectionProps) {
  const root = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ part: MessagePart; top: number; left: number } | null>(null);

  useEffect(() => {
    let pressing = false;
    const place = () => {
      const found = pressing ? null : readSelection();
      const box = root.current;
      const inBubble = (node: Node) => {
        const bubble = (node instanceof Element ? node : node.parentElement)?.closest(BUBBLE);
        return Boolean(bubble && box?.contains(bubble));
      };
      // Three clicks on the last paragraph end the selection after the bubble, so one end is sufficient.
      if (!found || !box || !(inBubble(found.range.startContainer) || inBubble(found.range.endContainer)))
        return setBar(null);
      const words = found.range.getBoundingClientRect();
      const area = box.getBoundingClientRect();
      if (words.bottom < area.top || words.top > area.bottom) return setBar(null);
      const above = words.top - area.top - SELECTION_BAR_HEIGHT - 8;
      setBar({
        part: found.part,
        top: Math.max(8, above),
        left: Math.min(area.width - 60, Math.max(60, words.left + words.width / 2 - area.left)),
      });
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    const onBar = (event: Event) =>
      event.target instanceof Element && Boolean(event.target.closest('[data-slot="message-selection-bar"]'));
    document.addEventListener("selectionchange", place, { signal });
    document.addEventListener("scroll", place, { signal, capture: true, passive: true });
    window.addEventListener("resize", place, { signal });
    // Wait for the end of the drag.
    const down = (event: Event) => {
      if (!onBar(event)) pressing = true;
    };
    const up = () => {
      if (!pressing) return;
      pressing = false;
      setTimeout(() => signal.aborted || place());
    };
    document.addEventListener("pointerdown", down, { signal, capture: true });
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, up, { signal, capture: true });
    return () => listeners.abort();
  }, []);

  return (
    <div ref={root} data-slot="message-selection" className={cn("relative flex min-h-0 flex-1 flex-col", className)}>
      {children}
      {bar ? (
        <div
          data-slot="message-selection-bar"
          role="toolbar"
          aria-label="Selected text"
          style={{ top: bar.top, left: bar.left }}
          className="absolute z-20 flex h-9 -translate-x-1/2 items-center gap-0.5 rounded-surface border border-border bg-popover p-1 shadow-solid-menu select-none"
        >
          {inPlace(actions, "selection").map((action) => {
            const Icon = ICONS[action.id];
            return (
              <Button
                key={action.id}
                variant="ghost"
                size="sm"
                // The press must not clear the selected words.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  action.onAction?.(bar.part);
                  setBar(null);
                }}
              >
                <Icon />
                {action.label}
              </Button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
