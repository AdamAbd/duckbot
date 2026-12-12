import { DesktopSuccess } from "@duckbot/features";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/desktop/signed-in")({
  ssr: false,
  head: () => ({ meta: [{ title: "Desktop sign-in · Duck Bot" }, { name: "robots", content: "noindex" }] }),
  component: DesktopSuccess,
});
