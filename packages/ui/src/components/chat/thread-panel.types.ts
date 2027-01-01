import type { ReactNode } from "react";

/** Slack-style Thread panel (400) to the right of a Channel. Footer is a reply Composer only. */
export interface ThreadPanelProps {
  /** Channel name with `#`, for example `#pricing-desk`. */
  channel: string;
  /** The message list owns the scroll area. */
  paged?: boolean;
  /** Channel options in the mobile header. */
  actions?: ReactNode;
  onClose?: () => void;
  /** Opening post, Replies Divider, replies. */
  children: ReactNode;
  /** A `Composer` with placeholder `Reply…`. */
  composer?: ReactNode;
  className?: string;
}
