import { createContext } from "react";

/** In a narrow window the open sidebar covers the page. `AppShell` then keeps the focus out of the page. */
export const ShellCoverContext = createContext<((covered: boolean) => void) | null>(null);
