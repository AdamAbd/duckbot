import type { ReactNode } from "react";
import type { ApprovalDetail } from "./approval.types";

export interface EmailCardProps {
  /** For example `Email · 09:12`. */
  meta: string;
  subject: string;
  /** For example `From dana@northwind.co · To chief-of-staff.alex@duckbot.email`. */
  route: string;
  /** Plain text from outside: links, HTML, and Markdown stay text. The card shows the first lines. */
  preview: string;
  /** Without it, there is no `Show email` button. */
  onShowEmail?: () => void;
  className?: string;
}

export interface EmailSendPreviewProps {
  /** Line above the title, for example `DeskCardHeader`. */
  meta?: ReactNode;
  title: string;
  description: string;
  to: string;
  subject: string;
  body: string;
  /** The other values of the request, for example `Cc`. */
  details?: readonly ApprovalDetail[];
  /** `preview`: Edit · Deny · Send. `edit`: body editable, Cancel · Save. `limit`: Send disabled. */
  state: "preview" | "edit" | "limit";
  /** Shows `Edited by you` under the body. */
  edited?: boolean;
  /** Status from the server, like the Approval Card. */
  status?: "pending" | "sending" | "denying";
  /** The last answer failed. */
  error?: string;
  /** A Live Call can only send the original email. */
  fixedInput?: boolean;
  onEdit?: () => void;
  onBodyChange?: (body: string) => void;
  onCancel?: () => void;
  onSave?: () => void;
  onDeny?: () => void;
  onSend?: () => void;
  className?: string;
}
