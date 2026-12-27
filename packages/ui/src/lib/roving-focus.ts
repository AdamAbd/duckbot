import type { FocusEvent, KeyboardEvent } from "react";

type Step = (index: number, count: number) => number;
type Keys = Record<string, Step>;

const first: Step = () => 0;
const last: Step = (_, count) => count - 1;
const previous: Step = (index, count) => (index - 1 + count) % count;
const next: Step = (index, count) => (index + 1) % count;

/** The keys that worked with Radix UI and that Base UI does not use. */
export const TAB_KEYS: Keys = { PageUp: first, PageDown: last };
export const RADIO_KEYS: Keys = { ...TAB_KEYS, Home: first, End: last };
export const TOGGLE_KEYS: Record<"horizontal" | "vertical", Keys> = {
  horizontal: { ...TAB_KEYS, ArrowUp: previous, ArrowDown: next },
  vertical: { ...TAB_KEYS, ArrowLeft: previous, ArrowRight: next },
};

/** For `onKeyDown` of a group of buttons. */
export function moveFocus(event: KeyboardEvent<HTMLElement>, keys: Keys) {
  const step = keys[event.key];
  if (!step || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled, [aria-disabled="true"])')];
  const index = items.findIndex((item) => item === event.target);
  if (index === -1) return;
  event.preventDefault();
  items[step(index, items.length)]?.focus();
}

/**
 * For `onFocus` of a group: the Tab key goes to the item that is on. Base UI looks for it only when the group mounts,
 * but the value can change later.
 */
export function focusChecked(event: FocusEvent<HTMLElement>) {
  const { currentTarget, relatedTarget, target } = event;
  if (currentTarget.contains(relatedTarget) || !target.matches(":focus-visible")) return;
  const checked = currentTarget.querySelector<HTMLElement>(
    'button:is([aria-checked="true"], [aria-pressed="true"]):not(:disabled)',
  );
  if (checked && checked !== target && target.getAttribute("aria-pressed") !== "true") checked.focus();
}
