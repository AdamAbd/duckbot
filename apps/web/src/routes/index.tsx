import { RegistryOutlet } from "@duckbot/features";
import { createFileRoute } from "@tanstack/react-router";

// Screens are client-only: they read the session and open the chat socket in the browser.
export const Route = createFileRoute("/")({ ssr: false, component: RegistryOutlet });
