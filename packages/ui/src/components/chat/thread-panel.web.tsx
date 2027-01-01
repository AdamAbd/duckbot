import { RightPanel } from "../shell/app-shell";
import type { ThreadPanelProps } from "./thread-panel.types";

export function ThreadPanel({ paged, channel, onClose, children, composer, className }: ThreadPanelProps) {
  return (
    <RightPanel
      title="Thread"
      description={channel}
      onClose={onClose}
      footer={composer ? <div className="px-1">{composer}</div> : undefined}
      className={className}
    >
      <div className={paged ? "flex h-full min-h-0 flex-col px-1" : "flex flex-col gap-4 px-5 py-2"}>{children}</div>
    </RightPanel>
  );
}
