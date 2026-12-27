import { House, RefreshCw } from "lucide-react";
import { useRetry } from "../../hooks/use-retry";
import { BrandMark } from "../brand/brand.web";
import { DuckAvatar } from "../brand/duck-avatar.web";
import { Button } from "../ui/button.web";
import type { StatusLayoutProps } from "./status-layout.types";

export function StatusLayout({ status, title, description, onHome, onRetry }: StatusLayoutProps) {
  const missing = status === 404;
  const { waiting, retry: tryAgain } = useRetry(onRetry);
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
              <Button loading={waiting} loadingLabel="Loading…" onClick={tryAgain}>
                {retry}
              </Button>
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
