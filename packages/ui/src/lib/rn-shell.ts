import * as React from "react";

export interface ShellState {
  /** The avatar at the left of a Top Bar without Back. */
  account: React.ReactNode;
  /** The page has the raised tab bar above its end. */
  hasTabBar: boolean;
}

/** What the mobile AppShell gives to the Top Bar and to the pages that scroll. */
export const ShellContext = React.createContext<ShellState | null>(null);
