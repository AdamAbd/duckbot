import { StatusLayout } from "@duckbot/ui";

interface StatusPageProps {
  status: 404 | 500;
  onHome?: () => void;
  onRetry?: () => unknown;
}

/** The Worker can render this page without providers or client scripts. */
export function StatusPage({ status, onHome, onRetry }: StatusPageProps) {
  const missing = status === 404;
  const title = missing ? "Page not found" : "Something went wrong";
  const description = missing
    ? "This link may be out of date. Check the address or go home."
    : "Duck Bot couldn’t load this page. Try again in a moment.";
  return <StatusLayout status={status} title={title} description={description} onHome={onHome} onRetry={onRetry} />;
}
