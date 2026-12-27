import {
  AuthLayout,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@duckbot/ui";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";

const ICON = { alert: CircleAlert, success: CircleCheck, expired: Clock };

export interface AuthNoticeProps {
  icon: keyof typeof ICON;
  title: string;
  description: string;
  /** One action at most. */
  action?: { label: string; onClick: () => void };
}

/** A state of sign-in without a form: Desktop recovery and the browser page after Desktop sign-in. */
export function AuthNotice({ icon, title, description, action }: AuthNoticeProps) {
  const Icon = ICON[icon];
  return (
    <AuthLayout>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        {action ? (
          <EmptyContent>
            <Button onClick={action.onClick}>{action.label}</Button>
          </EmptyContent>
        ) : null}
      </Empty>
    </AuthLayout>
  );
}
