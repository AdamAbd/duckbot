export const PAIRING_CODE_LENGTH = 9;

/** Desktop pairing code input: 3 groups of 3, label `Pairing code`. */
export interface PairingCodeProps {
  value?: string;
  onChange?: (value: string) => void;
  /** Called when all 9 characters are filled. */
  onComplete?: (value: string) => void;
  invalid?: boolean;
  /** Error line under the input, for example `That code expired. Get a new one on your Desktop.` */
  error?: string;
  disabled?: boolean;
  className?: string;
}
