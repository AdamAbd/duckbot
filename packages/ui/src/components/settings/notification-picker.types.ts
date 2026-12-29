export type NotificationPickerValue = "needs-you" | "everything" | "nothing";

/** The order of the design. */
export const NOTIFICATION_OPTIONS: ReadonlyArray<{ value: NotificationPickerValue; label: string }> = [
  { value: "needs-you", label: "Needs you" },
  { value: "everything", label: "Everything" },
  { value: "nothing", label: "Nothing" },
];

/** Three pictures of what arrives (Figma `Feature / Notifications / Choice`). */
export interface NotificationPickerProps {
  /** Accessible name of the group. */
  label: string;
  value: NotificationPickerValue;
  onValueChange: (value: NotificationPickerValue) => void;
}
