import { useMemo } from "react";
import { cn } from "../../lib/cn";
import { qrMatrix, qrSvgPath } from "../../lib/qr";
import type { QrCodeProps } from "./qr-code.types";

/** Local SVG QR code. Always renders black modules on a white quiet zone so cameras scan in light and dark themes. */
export function QrCode({ value, size = 192, label = "QR code", className }: QrCodeProps) {
  const { viewBox, d } = useMemo(() => qrSvgPath(qrMatrix(value)), [value]);
  return (
    <div
      data-slot="qr-code"
      className={cn("inline-flex items-center justify-center rounded-xl border border-border bg-white p-2", className)}
    >
      <svg role="img" aria-label={label} width={size} height={size} viewBox={viewBox} shapeRendering="crispEdges">
        <rect width="100%" height="100%" fill="#ffffff" />
        <path d={d} fill="#000000" />
      </svg>
    </div>
  );
}
