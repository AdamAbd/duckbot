import { Upload } from "lucide-react";

/**
 * Covers the full chat panel while the User drags files over it. It takes the pointer, so each drop lands
 * here and not in the text field.
 */
export function FileDropOverlay() {
  return (
    <div
      role="status"
      data-slot="file-drop-overlay"
      className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-background/95 text-center text-sm"
    >
      <span aria-hidden className="absolute inset-2 rounded-surface border-2 border-dashed border-foreground/30" />
      <Upload className="mb-1 size-6" aria-hidden />
      <span className="font-medium">Drop up to 4 files</span>
      <span className="text-muted-foreground">PDF, text, CSV, JSON or images, 5 MB each</span>
    </div>
  );
}
