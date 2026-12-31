export const PAIRING_CODE_LENGTH = 8;

/** Desktop pairing code input: 2 groups of 4, label `Pairing code`. */
export interface PairingCodeProps {
  value?: string;
  onChange?: (value: string) => void;
  /** Called when all 8 characters are filled. */
  onComplete?: (value: string) => void;
  invalid?: boolean;
  /** Error line under the input, for example `That code expired. Get a new one on your Desktop.` */
  error?: string | undefined;
  disabled?: boolean;
  autoFocus?: boolean;
  onSubmit?: () => void;
  className?: string;
}
