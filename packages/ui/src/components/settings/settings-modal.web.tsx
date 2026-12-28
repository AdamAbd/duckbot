import { ChevronLeft, LogOut, X } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/cn";
import { ListCard, ListRow, SectionHeader } from "../list/list";
import { ActionBar } from "../page/action-bar";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { currentTab, type SettingsModalProps } from "./settings-modal.types";

/** Close and Back of a narrow window. */
const ROUND = "size-11 rounded-full";

function Tabs({
  groups,
  tab,
  onTabChange,
  openTab,
}: Pick<SettingsModalProps, "groups" | "tab" | "onTabChange"> & { openTab: RefObject<HTMLButtonElement | null> }) {
  return (
    <nav aria-label="Settings" className="relative flex w-55 shrink-0 flex-col gap-3 overflow-y-auto p-3">
      {groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label} className="flex flex-col gap-1">
          <p className="px-2 pt-1 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
          {group.tabs.map((t) => {
            const active = t.value === tab;
            return (
              <button
                key={t.value}
                ref={active ? openTab : undefined}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onTabChange(t.value)}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-2 focus-line rounded-control border border-transparent px-2 text-left text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent",
                  active && "border-border bg-raised shadow-solid-raised hover:bg-raised",
                )}
              >
                {t.icon}
                {t.label}
                {t.attention ? (
                  <span className="mr-1 ml-auto size-2 rounded-full bg-warning">
                    <span className="sr-only">{`, ${t.attention}`}</span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** The full-screen list of a narrow window. */
function TabList({
  groups,
  onTabChange,
  onLogOut,
  list,
}: Pick<SettingsModalProps, "groups" | "onTabChange" | "onLogOut"> & { list: RefObject<HTMLElement | null> }) {
  return (
    <nav ref={list} aria-label="Settings" className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 px-4 py-2">
        <DialogClose render={<Button variant="outline" size="icon" className={ROUND} aria-label="Close" />}>
          <X />
        </DialogClose>
        <DialogTitle className="min-w-0 flex-1 text-center">Settings</DialogTitle>
        <span className="size-11" />
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-2 pb-6">
        {groups.map((group) => (
          <section key={group.label} className="flex flex-col gap-2">
            <SectionHeader title={group.label} />
            <ListCard>
              {group.tabs.map((t) => (
                <div key={t.value} data-tab={t.value}>
                  <ListRow
                    media={t.icon}
                    title={t.label}
                    value={t.attention ?? t.status}
                    valueTone={t.attention ? "warning" : "muted"}
                    chevron
                    onSelect={() => onTabChange(t.value)}
                  />
                </div>
              ))}
            </ListCard>
          </section>
        ))}
        {onLogOut ? (
          <ListCard>
            <ListRow media={<LogOut className="size-4" aria-hidden />} title="Log out" onSelect={onLogOut} />
          </ListCard>
        ) : null}
      </div>
    </nav>
  );
}

export function SettingsModal({
  open,
  onOpenChange,
  groups,
  tab,
  onTabChange,
  title,
  description,
  pageKey = tab,
  onBack,
  action,
  actionVariant = "outline",
  children,
  bottomBar,
  fill = false,
  showIndex = false,
  onShowIndex,
  onLogOut,
}: SettingsModalProps) {
  const narrow = useIsMobile();
  const popup = useRef<HTMLDivElement>(null);
  const openTab = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const current = currentTab(groups, tab);
  const back = onBack ?? (narrow ? onShowIndex : undefined);

  // The control that opened the list or the page is gone in a narrow window, and its focus with it.
  const shown = narrow ? (showIndex ? "list" : "page") : "both";
  const last = useRef({ shown, tab });
  useEffect(() => {
    const before = last.current;
    last.current = { shown, tab: shown === "list" ? before.tab : tab };
    if (before.shown === shown) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused !== popup.current) return;
    if (shown === "list") {
      list.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(before.tab)}"] button`)?.focus();
    } else (shown === "page" ? backButton : openTab).current?.focus();
  }, [shown, tab]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popup}
        data-testid="settings"
        className="flex h-[min(828px,calc(100vh-2rem))] w-[880px] max-w-[calc(100%-2rem)] gap-0 overflow-clip bg-sidebar p-0 max-md:top-0 max-md:left-0 max-md:h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:bg-background sm:max-md:max-w-none md:max-w-[min(880px,calc(100%-2rem))] md:rounded-3xl"
        showCloseButton={false}
        initialFocus={() => openTab.current ?? backButton.current ?? true}
      >
        {!narrow ? (
          <Tabs groups={groups} tab={tab} onTabChange={onTabChange} openTab={openTab} />
        ) : showIndex ? (
          <TabList groups={groups} onTabChange={onTabChange} onLogOut={onLogOut} list={list} />
        ) : null}
        {narrow && showIndex ? null : (
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background md:my-2 md:mr-2 md:rounded-2xl md:border">
            <header className="flex shrink-0 items-center gap-2 px-4 py-2 md:px-6 md:pt-4 md:pb-3">
              {back ? (
                <Button
                  ref={backButton}
                  variant={narrow ? "outline" : "ghost"}
                  size="icon-sm"
                  aria-label="Back"
                  onClick={back}
                  className={narrow ? ROUND : undefined}
                >
                  <ChevronLeft />
                </Button>
              ) : null}
              <DialogTitle className="min-w-0 flex-1 truncate max-md:text-center">
                {title ?? current?.label ?? "Settings"}
              </DialogTitle>
              {action ? (
                <Button
                  variant={actionVariant}
                  size="sm"
                  onClick={action.onAction}
                  disabled={action.disabled}
                  loading={action.loading}
                  loadingLabel={action.loadingLabel}
                >
                  {action.media}
                  {action.label}
                </Button>
              ) : narrow ? (
                <span className="size-11" />
              ) : null}
              {narrow ? null : (
                <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}>
                  <X />
                </DialogClose>
              )}
            </header>
            {/* `relative` keeps hidden inputs and screen reader text in this scroll area. Else a link to a section scrolls the window. */}
            <div
              key={pageKey}
              className={cn(
                "relative min-h-0 flex-1",
                fill ? "flex flex-col" : "overflow-y-auto px-4 pt-1 pb-6 md:px-6",
              )}
            >
              <DialogDescription className={description ? "pb-4" : "sr-only"}>
                {description ?? current?.description}
              </DialogDescription>
              {children}
            </div>
            {narrow && bottomBar ? <ActionBar>{bottomBar}</ActionBar> : null}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
