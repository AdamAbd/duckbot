import {
  BrandMark,
  Button,
  DuckAvatar,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PLATFORM,
} from "@duckbot/ui";
import { House, RefreshCw } from "lucide-react";

interface StatusPageProps {
  status: 404 | 500;
  onHome?: () => void;
  onRetry?: () => void;
}

/** The Worker can render this page without providers or client scripts. */
export function StatusPage({ status, onHome, onRetry }: StatusPageProps) {
  const missing = status === 404;
  const title = missing ? "Page not found" : "Something went wrong";
  const description = missing
    ? "This link may be out of date. Check the address or go home."
    : "Duck Bot couldn’t load this page. Try again in a moment.";
  if ((PLATFORM as string) === "native") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyTitle>
            {status} · {title}
          </EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {!missing && onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
          <Button onClick={onHome}>Go home</Button>
        </EmptyContent>
      </Empty>
    );
  }
  const home = (
    <>
      <House aria-hidden />
      Go home
    </>
  );
  const retry = (
    <>
      <RefreshCw aria-hidden />
      Try again
    </>
  );
  const variant = missing ? "default" : "outline";
  return (
    <main
      data-status={status}
      className="relative flex h-svh flex-col overflow-y-auto bg-background px-5 py-20 text-foreground"
    >
      <div className="absolute top-5 left-5 flex items-center gap-2 text-sm font-medium sm:top-8 sm:left-10">
        <BrandMark size={32} className="shrink-0" />
        <span aria-hidden>Duck Bot</span>
      </div>
      <div className="m-auto flex w-full max-w-chat-column flex-col items-center gap-6 text-center">
        <div className="relative flex h-36 w-80 max-w-full items-center justify-center" aria-hidden>
          <span className="text-[min(36vw,128px)] leading-none font-bold tracking-[-0.06em]">{status}</span>
          <DuckAvatar
            character={missing ? "research-bot" : "code-bot"}
            size={88}
            className="absolute top-[58px] left-[70%] max-w-[30%] object-contain"
          />
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold">
            <span className="sr-only">{status} · </span>
            {title}
          </h1>
          <p className="text-sm text-balance text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {!missing &&
            (onRetry ? (
              <Button onClick={onRetry}>{retry}</Button>
            ) : (
              <Button asChild>
                <a href="">{retry}</a>
              </Button>
            ))}
          {onHome ? (
            <Button variant={variant} onClick={onHome}>
              {home}
            </Button>
          ) : (
            <Button variant={variant} asChild>
              <a href="/">{home}</a>
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
