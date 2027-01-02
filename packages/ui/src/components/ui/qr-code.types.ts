export interface QrCodeProps {
  /** UTF-8 string to encode locally (max 134 bytes). Never sent to any external service. */
  value: string;
  /** Rendered width and height in pixels (default 192). */
  size?: number;
  /** Accessible label for screen readers. */
  label?: string;
  className?: string;
}
