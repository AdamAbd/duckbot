import * as React from "react";

export interface ShellState {
  openSidebar: () => void;
  closeSidebar: () => void;
}

/** Mobile AppShell state: the Top Bar hamburger opens the sidebar drawer, destinations and rows close it. */
export const ShellContext = React.createContext<ShellState | null>(null);
