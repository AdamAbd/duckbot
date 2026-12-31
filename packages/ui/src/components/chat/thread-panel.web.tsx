import { RightPanel } from "../shell/app-shell";
import type { ThreadPanelProps } from "./thread-panel.types";

export function ThreadPanel({ channel, onClose, children, composer, className }: ThreadPanelProps) {
  return (
    <RightPanel
      title="Thread"
      description={channel}
      onClose={onClose}
      footer={composer ? <div className="px-1">{composer}</div> : undefined}
      className={className}
    >
      <div className="flex flex-col gap-4 px-5 py-2">{children}</div>
    </RightPanel>
  );
}
