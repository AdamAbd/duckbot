import { ChevronLeft, LogOut, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/cn";
import { ListCard, ListRow, SectionHeader } from "../list/list";
import { ActionBar } from "../page/action-bar";
import { InlineEmpty } from "../page/inline-empty";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Kbd } from "../ui/kbd";
import { PopoverBoundary } from "../ui/popover";
import { currentTab, SETTINGS_SEARCH, type SettingsModalProps, type SettingsModalSearch } from "./settings-modal.types";

/** Close and Back of a narrow window. */
const ROUND = "size-11 rounded-full";

/** The User types in this element, so `/` is text. */
const isField = (element: Element) =>
  element.matches("input, textarea, select") || (element as HTMLElement).isContentEditable;

function SearchField({
  search,
  field,
  wide = false,
}: {
  search: SettingsModalSearch;
  field: RefObject<HTMLInputElement | null>;
  wide?: boolean;
}) {
  return (
    <InputGroup className={cn("rounded-control! bg-track", wide ? "h-9" : "h-11")}>
      <InputGroupAddon className={wide ? undefined : "pl-3.5"}>
        <Search aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        className={wide ? "pl-2!" : "pl-2.5!"}
        type="search"
        autoComplete="off"
        autoFocus={!wide}
        aria-label={SETTINGS_SEARCH.label}
        aria-keyshortcuts={wide ? "/" : undefined}
        placeholder={SETTINGS_SEARCH.label}
        value={search.query}
        onChange={(e) => search.onQueryChange(e.target.value)}
      />
      {wide && !search.query ? (
        <InputGroupAddon align="inline-end">
          <Kbd aria-hidden>/</Kbd>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

/** Tells a screen reader how many settings match. It stays in the page, so that each change is read. */
function ResultCount({ search }: { search: SettingsModalSearch }) {
  const n = search.results.length;
  return (
    <p role="status" className="sr-only">
      {search.query.trim() ? `${n} ${n === 1 ? "setting" : "settings"} found` : ""}
    </p>
  );
}

/** The results of a wide window, in the place of the tabs. */
function Results({ results, onSelect }: SettingsModalSearch) {
  return (
    <nav
      aria-label={SETTINGS_SEARCH.label}
      className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pt-3 pb-3"
    >
      {results.length === 0 ? <InlineEmpty {...SETTINGS_SEARCH.empty} /> : null}
      {results.map((r) => (
        <button
          key={r.id}
          type="button"
          aria-current={r.active ? "page" : undefined}
          onClick={() => onSelect(r.id)}
          className={cn(
            "flex shrink-0 items-center gap-2 focus-line rounded-control px-2 py-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent",
            r.active && "border border-border bg-raised shadow-solid-raised hover:bg-raised",
          )}
        >
          {r.icon}
          <span className="flex min-w-0 flex-col">
            <span className={r.active ? "font-semibold" : "font-medium"}>{r.label}</span>
            <span className="text-xs text-muted-foreground">{r.tab}</span>
          </span>
        </button>
      ))}
    </nav>
  );
}

/** The search page of a narrow window. */
function SearchPage({
  search,
  field,
  onBack,
  onSelect,
}: {
  search: SettingsModalSearch;
  field: RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 px-4 py-2">
        <Button variant="outline" size="icon" className={ROUND} aria-label="Back" onClick={onBack}>
          <ChevronLeft />
        </Button>
        <DialogTitle className="min-w-0 flex-1 text-center">Search</DialogTitle>
        <span className="size-11" />
      </header>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-6">
        {!search.query.trim() ? (
          <p className="text-center text-sm text-muted-foreground">{SETTINGS_SEARCH.hint}</p>
        ) : search.results.length === 0 ? (
          <InlineEmpty {...SETTINGS_SEARCH.empty} />
        ) : (
          <ListCard>
            {search.results.map((r) => (
              <ListRow
                key={r.id}
                media={r.icon}
                title={r.label}
                description={r.tab}
                chevron
                onSelect={() => onSelect(r.id)}
              />
            ))}
          </ListCard>
        )}
        <ResultCount search={search} />
      </div>
      <ActionBar>
        <SearchField search={search} field={field} />
      </ActionBar>
    </section>
  );
}

function Tabs({
  groups,
  tab,
  onTabChange,
  openTab,
}: Pick<SettingsModalProps, "groups" | "tab" | "onTabChange"> & { openTab: RefObject<HTMLButtonElement | null> }) {
  return (
    <nav aria-label="Settings" className="relative flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3 pt-3 pb-3">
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
                  "flex h-9 shrink-0 items-center gap-2 focus-line rounded-full px-2 text-left text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent",
                  active &&
                    "border border-border bg-raised font-semibold text-sidebar-accent-foreground shadow-solid-raised hover:bg-raised",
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
  onSearch,
  list,
}: Pick<SettingsModalProps, "groups" | "onTabChange" | "onLogOut"> & {
  onSearch?: () => void;
  list: RefObject<HTMLElement | null>;
}) {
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
      {onSearch ? (
        <ActionBar>
          <button
            type="button"
            data-search
            onClick={onSearch}
            className="focus-line flex h-11 w-full items-center gap-2.5 rounded-full bg-track px-3.5 text-left text-sm text-muted-foreground"
          >
            <Search className="size-4" aria-hidden />
            {SETTINGS_SEARCH.label}
          </button>
        </ActionBar>
      ) : null}
    </nav>
  );
}

export function SettingsModal({
  open,
  onOpenChange,
  groups,
  search,
  tab,
  onTabChange,
  title,
  narrowTitle,
  headerMenu,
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
  const [page, setPage] = useState<HTMLElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const openTab = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Narrow window: the search page is above the list.
  const [searching, setSearching] = useState(false);
  const searchPage = narrow && showIndex && searching ? search : undefined;
  const current = currentTab(groups, tab);
  const appDescription = tab === "apps" && !!description;
  const back = onBack ?? (narrow ? onShowIndex : undefined);

  // The control that opened the list or the page is gone in a narrow window, and its focus with it.
  const shown = narrow ? (searchPage ? "search" : showIndex ? "list" : "page") : "both";
  const last = useRef({ shown, tab });
  useEffect(() => {
    const before = last.current;
    last.current = { shown, tab: shown === "list" || shown === "search" ? before.tab : tab };
    if (before.shown === shown) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused !== popup.current) return;
    if (shown === "search") field.current?.focus();
    else if (shown === "list" && before.shown === "search") {
      list.current?.querySelector<HTMLElement>("[data-search]")?.focus();
    } else if (shown === "list") {
      list.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(before.tab)}"] button`)?.focus();
    } else (shown === "page" ? backButton : openTab).current?.focus();
  }, [shown, tab]);

  const leaveSearch = () => {
    setSearching(false);
    search?.onQueryChange("");
  };
  // The first Escape clears the search, the next one closes Settings. A menu or a dialog above gets the key first.
  // No handler without a text: a Drawer below prevents the key, and then the dialog would obey that.
  const clearSearch =
    search?.query && (!narrow || searchPage)
      ? (event: Event) => {
          event.preventDefault();
          search.onQueryChange("");
          // The result that had the focus is gone.
          field.current?.focus();
        }
      : undefined;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const target = event.target as Element;
    // The key of a menu or a dialog above Settings also arrives here.
    if (!search || isField(target) || !popup.current?.contains(target)) return;
    if (narrow && !showIndex) return;
    event.preventDefault();
    if (narrow) setSearching(true);
    else field.current?.focus();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popup}
        data-testid="settings"
        className="flex h-[min(828px,calc(100vh-2rem))] w-[880px] max-w-[calc(100%-2rem)] gap-0 overflow-clip bg-sidebar p-0 max-md:top-0 max-md:left-0 max-md:h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:bg-background sm:max-md:max-w-none md:max-w-[min(880px,calc(100%-2rem))] md:rounded-4xl md:border md:border-transparent"
        showCloseButton={false}
        onEscapeKeyDown={clearSearch}
        onKeyDown={onKeyDown}
        initialFocus={() => openTab.current ?? backButton.current ?? true}
      >
        {!narrow ? (
          <div className="my-2 flex w-55 shrink-0 flex-col">
            {search ? (
              <div className="shrink-0 px-3 pt-2.5">
                <SearchField search={search} field={field} wide />
                <ResultCount search={search} />
              </div>
            ) : null}
            {search?.query.trim() ? (
              <Results {...search} />
            ) : (
              <Tabs groups={groups} tab={tab} onTabChange={onTabChange} openTab={openTab} />
            )}
          </div>
        ) : searchPage ? (
          <SearchPage
            search={searchPage}
            field={field}
            onBack={leaveSearch}
            onSelect={(id) => {
              searchPage.onSelect(id);
              leaveSearch();
            }}
          />
        ) : showIndex ? (
          <TabList
            groups={groups}
            onTabChange={onTabChange}
            onLogOut={onLogOut}
            onSearch={search ? () => setSearching(true) : undefined}
            list={list}
          />
        ) : null}
        {narrow && showIndex ? null : (
          <section
            ref={setPage}
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-background md:my-2 md:mr-2 md:rounded-2xl md:ring-1 md:ring-border"
          >
            <header
              className={cn(
                "flex shrink-0 items-center gap-2 px-4 py-2 md:px-6 md:pt-4 md:pb-4",
                appDescription && "md:items-start md:pb-1",
              )}
            >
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
              {narrow && narrowTitle ? <span className="flex-1" /> : null}
              {appDescription && !narrow ? (
                <div className="min-w-0 flex-1">
                  <DialogTitle className="truncate leading-7">{title ?? current?.label}</DialogTitle>
                  <DialogDescription>{description}</DialogDescription>
                </div>
              ) : narrow && narrowTitle === "below" ? null : (
                <DialogTitle
                  className={
                    narrow && narrowTitle === "content"
                      ? "sr-only"
                      : "min-w-0 flex-1 truncate font-semibold max-md:text-center"
                  }
                  role={narrow && narrowTitle === "content" ? "presentation" : undefined}
                >
                  {title ?? current?.label ?? "Settings"}
                </DialogTitle>
              )}
              {narrow && headerMenu ? (
                headerMenu
              ) : action ? (
                <Button
                  variant={actionVariant === "icon" ? (narrow ? "outline" : "ghost") : actionVariant}
                  size={actionVariant === "icon" ? "icon-sm" : "sm"}
                  {...(actionVariant === "icon" ? { "aria-label": action.label } : {})}
                  className={
                    narrow && actionVariant === "icon"
                      ? ROUND
                      : narrow
                        ? tab === "bots" || tab === "apps" || tab === "skills"
                          ? "h-11 rounded-full px-4"
                          : "relative after:absolute after:-inset-y-2 after:inset-x-0 after:min-w-11 after:justify-self-center"
                        : tab === "bots"
                          ? "h-8"
                          : undefined
                  }
                  onClick={action.onAction}
                  disabled={action.disabled}
                  loading={action.loading}
                  loadingLabel={action.loadingLabel}
                >
                  {action.media}
                  {actionVariant === "icon" ? null : action.label}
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
            {narrow && narrowTitle === "below" ? (
              <DialogTitle className={cn("px-4 text-2xl! font-semibold", !appDescription && "pb-4")}>
                {title ?? current?.label}
              </DialogTitle>
            ) : null}
            {/* `relative` keeps hidden inputs and screen reader text in this scroll area. Else a link to a section scrolls the window. */}
            <div
              key={pageKey}
              className={cn(
                "relative min-h-0 flex-1",
                fill ? "flex flex-col" : "overflow-y-auto px-4 pt-1 pb-6 md:px-6",
              )}
            >
              {appDescription && !narrow ? null : (
                <DialogDescription className={appDescription ? "pb-6" : description ? "pb-4 empty:pb-0" : "sr-only"}>
                  {description ?? current?.description}
                </DialogDescription>
              )}
              <PopoverBoundary value={page}>{children}</PopoverBoundary>
            </div>
            {narrow && bottomBar ? <ActionBar>{bottomBar}</ActionBar> : null}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
