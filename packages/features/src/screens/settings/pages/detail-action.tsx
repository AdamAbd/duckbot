import type { ReactNode } from "react";
import { Button, PLATFORM, type ActionProps } from "@duckbot/ui";
import { useHeaderAction } from "../header";

interface DetailActionProps extends ActionProps {
  accessibleName?: string;
  headerMenu?: ReactNode;
}

/** Keep the primary App or Skill action in reach when the User scrolls. */
function MobileAction(props: DetailActionProps) {
  useHeaderAction({ ...props, narrowBottom: true });
  return null;
}

export function DetailAction(props: DetailActionProps) {
  if ((PLATFORM as string) === "native") return <MobileAction {...props} />;
  return (
    <Button
      size="sm"
      aria-label={props.accessibleName}
      disabled={props.disabled}
      loading={props.loading}
      loadingLabel={props.loadingLabel}
      onClick={props.onAction}
    >
      {props.label}
    </Button>
  );
}
