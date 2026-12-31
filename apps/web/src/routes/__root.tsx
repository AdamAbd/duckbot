import { StatusPage } from "@duckbot/features";
import { HeadContent, Outlet, Scripts, createRootRoute, useMatchRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppProviders } from "#/providers";
import appCss from "#/styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Duck Bot" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  errorComponent: ({ reset }) => <StatusPage status={500} onRetry={reset} />,
  shellComponent: RootDocument,
  component: RootComponent,
});

function RootComponent() {
  // Device synchronization counts as web use. A Desktop sign-in only returns the User to Desktop.
  const matchRoute = useMatchRoute();
  if (matchRoute({ to: "/desktop/signed-in" })) return <Outlet />;
  return (
    <AppProviders>
      <Outlet />
    </AppProviders>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
