import * as React from "react";

export interface ShellState {
  /** The avatar at the left of a Top Bar without Back. */
  account: React.ReactNode;
}

/** What the mobile AppShell gives to the Top Bar. */
export const ShellContext = React.createContext<ShellState | null>(null);
