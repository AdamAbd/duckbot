export interface StatusLayoutProps {
  title: string;
  description: string;
  status: 404 | 500;
  onHome?: () => void;
  /** Returns its promise, so `Try again` shows `Loading…` and starts no second check. */
  onRetry?: () => unknown;
}
