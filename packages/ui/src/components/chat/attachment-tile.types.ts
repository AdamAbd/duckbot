import type { ReactNode } from "react";
import type { ChatAttachmentData } from "./model";

/** One file in the Composer or above a sent message. 64 px high on web and Desktop, 96 × 96 on mobile. */
export interface AttachmentTileProps {
  attachment: ChatAttachmentData;
  /** Select the tile: open the preview. */
  onOpen?: () => void;
  /** Select a failed tile: upload the file again. */
  onRetry?: () => void;
  /** Composer only. */
  onRemove?: () => void;
  /** Web and Desktop: the User drags the tile (`true`), for example into the text, or the drag ended (`false`). */
  onDrag?: (dragging: boolean) => void;
  /** The tile shows, so a sent picture loads now. Web: the tile is in view. Mobile: the list has the tile. */
  onShow?: () => void;
  className?: string;
}

/** The tiles of one message, or of the Composer. */
export interface AttachmentTilesProps {
  /** Files of the User align to the end. */
  align?: "start" | "end";
  children: ReactNode;
}

/** Content of a file. It never runs: pictures are `<img>`, text is plain text, a PDF is drawn on a canvas. */
export type FilePreviewContent =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "image"; src: string }
  /** `cut`: only the first part of the text is here. */
  | { kind: "text"; text: string; cut: boolean }
  | { kind: "pdf"; data: Uint8Array };

export interface FilePreviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  /** For example `PDF · 1.8 MB`. */
  meta: string;
  content: FilePreviewContent;
  /**
   * The file is a picture, which opens large on a dark page. `width` and `height` in pixels: the frame has its final
   * size before the picture comes. Without them, the frame has a fixed size.
   */
  picture?: { width?: number | undefined; height?: number | undefined };
  /** Without it, there is no download button. */
  onDownload?: () => void;
  /** Pictures only. Without it, there is no copy button. */
  onCopy?: () => void;
  onRetry?: () => void;
}
