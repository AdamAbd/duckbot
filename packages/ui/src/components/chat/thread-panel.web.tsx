import { RightPanel } from "../shell/app-shell";
import type { ThreadPanelProps } from "./thread-panel.types";

export function ThreadPanel({ channel, onClose, children, composer, className }: ThreadPanelProps) {
  return (
    <RightPanel title="Thread" description={channel} onClose={onClose} footer={composer} className={className}>
      <div className="flex flex-col gap-4 px-4 py-2">{children}</div>
    </RightPanel>
  );
}
