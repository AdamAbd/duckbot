import type { ReactNode } from "react";
import { usePlatform } from "@duckbot/data";
import { Button, useIsMobile, type ActionProps } from "@duckbot/ui";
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
  const narrow = useIsMobile();
  const platform = usePlatform().kind;
  if (platform === "mobile" || (narrow && platform === "web")) return <MobileAction {...props} />;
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
