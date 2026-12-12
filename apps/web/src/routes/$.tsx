import { RegistryOutlet } from "@duckbot/features";
import { createFileRoute } from "@tanstack/react-router";

/** Every app route comes from the shared registry (`@duckbot/features` `appRoutes`). */
export const Route = createFileRoute("/$")({ ssr: false, component: RegistryOutlet });
