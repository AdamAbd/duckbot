import { Button, Icon, InlineEmpty } from "@duckbot/ui";
import { CircleAlert } from "lucide-react";
import { LoadFailure } from "./load-failure";

/** The main content of a page did not load (Figma `Page / Recovery`). */
export function PageFailure({
  description = "Check your connection, then try again.",
  ...props
}: {
  subject: string;
  description?: string;
  onRetry: () => unknown;
}) {
  return <LoadFailure {...props} description={description} icon={<Icon as={CircleAlert} />} />;
}

/** The address of a Task or a Routine that no longer exists. A second request does not help. */
export function ItemRemoved({
  item,
  description,
  backLabel,
  onBack,
}: {
  item: string;
  description: string;
  backLabel: string;
  onBack: () => void;
}) {
  return (
    <InlineEmpty
      title={`${item} no longer available`}
      description={description}
      icon={<Icon as={CircleAlert} />}
      tile="muted"
    >
      <Button onClick={onBack}>{backLabel}</Button>
    </InlineEmpty>
  );
}
