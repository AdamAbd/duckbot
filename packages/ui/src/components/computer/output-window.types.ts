import type { ReactNode } from "react";

export interface OutputWindowProps {
  title: "Computer" | "Output";
  avatar: ReactNode;
  label: string;
  description: string;
  onClose: () => void;
  status?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}

export interface OutputScrollProps {
  children: ReactNode;
  lastSeq: number | undefined;
  pendingGaps: unknown;
}
