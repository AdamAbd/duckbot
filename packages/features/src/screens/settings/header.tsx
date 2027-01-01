import type { ActionProps } from "@duckbot/ui";
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";

/** Header action a page puts next to the modal title (`Install`, `Connect`, `Add secret`). */
export interface PageHeaderAction extends ActionProps {
  /** Keep the primary action below the scroll area on narrow screens. */
  narrowBottom?: boolean | undefined;
  accessibleName?: string | undefined;
  variant?: "outline" | "default" | "icon";
  /** Small pictures before the label. Keep the same node between renders (`useMemo`). */
  media?: ReactNode;
  /** A stable menu next to Back when the action is below the page. */
  headerMenu?: ReactNode;
}

type SetAction = (action: PageHeaderAction | null) => void;

export const HeaderActionContext = createContext<SetAction>(() => {});

/**
 * Register the header action of the current page. Pass `null` for none.
 * `onAction` can be a new function on every render: the hook keeps the latest one in a ref and
 * registers a stable wrapper, so the host does not re-render in a loop (D13).
 */
export function useHeaderAction(action: PageHeaderAction | null): void {
  const set = useContext(HeaderActionContext);
  const label = action?.label;
  const narrowBottom = action?.narrowBottom;
  const accessibleName = action?.accessibleName;
  const disabled = action?.disabled;
  const variant = action?.variant;
  const headerMenu = action?.headerMenu;
  const media = action?.media;
  const loading = action?.loading;
  const loadingLabel = action?.loadingLabel;
  const latest = useRef(action?.onAction);
  useEffect(() => {
    latest.current = action?.onAction;
  });
  const onAction = useCallback(() => latest.current?.(), []);
  useEffect(() => {
    set(
      label
        ? { label, narrowBottom, accessibleName, disabled, variant, media, headerMenu, loading, loadingLabel, onAction }
        : null,
    );
  }, [set, label, narrowBottom, accessibleName, disabled, variant, media, headerMenu, loading, loadingLabel, onAction]);
  useEffect(() => () => set(null), [set]);
}
