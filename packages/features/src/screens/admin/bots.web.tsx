import { useState } from "react";
import { type AdminBot, useAdminBots, useChangeReadyBot } from "@duckbot/data";
import { Button, Card, DuckAvatar, Input, Tabs, TabsList, TabsTrigger } from "@duckbot/ui";
import { ChevronRight, Plus, Search } from "lucide-react";
import { useNavigation } from "../../navigation";
import { BotEditor, BotHeader } from "./bot-editor.web";

function testCount(bot: AdminBot) {
  const results = bot.test?.results;
  return results ? results.filter((r) => r.passed).length + " of " + results.length : "Not tested";
}

function Results({ bot }: { bot: AdminBot }) {
  const nav = useNavigation();
  const change = useChangeReadyBot();
  const { id, revision, test, draft } = bot;
  const back = () => nav.navigate("/admin/bots/" + id);
  return (
    <div className="grid gap-6">
      <BotHeader
        title={"Test of " + draft.name}
        description={`Version ${bot.version} · ${test ? new Date(test.at).toLocaleString() + " · " + testCount(bot) + " passed" : "Not tested"}`}
        back={back}
      >
        {!bot.live && (
          <Button size="sm" disabled={change.isPending} onClick={() => change.mutate({ action: "test", id, revision })}>
            {change.isPending ? "Testing…" : "Run again"}
          </Button>
        )}
      </BotHeader>
      {change.error && <p role="alert">{change.error.message}</p>}
      {draft.examples.map(({ question, expected }, index) => {
        const result = test?.results[index];
        return (
          <Card key={question + index} className="gap-2 p-4 wrap-anywhere">
            <div className="flex justify-between gap-3">
              <strong className="font-medium">{question}</strong>
              {result && (
                <span className="shrink-0">
                  <span className={result.passed ? "text-green-500" : "text-destructive"}>● </span>
                  {result.passed ? "Passed" : "Failed"}
                </span>
              )}
            </div>
            <p className="text-muted-foreground">Expected: {expected}</p>
            <p className="whitespace-pre-wrap">{result?.answer}</p>
          </Card>
        );
      })}
    </div>
  );
}

const columns =
  "grid grid-cols-[1fr_auto_auto] items-center gap-3 md:grid-cols-[1fr_128px_108px_16px] xl:grid-cols-[1fr_80px_120px_88px_128px_108px_16px]";
export function AdminBots() {
  const nav = useNavigation();
  const catalog = useAdminBots();
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [, , , id, test] = nav.pathname.split("/");
  if (catalog.isError) return <Button onClick={() => void catalog.refetch()}>Try again</Button>;
  if (!catalog.data) return <p>Loading Bots…</p>;
  const bots = catalog.data;
  const bot = bots.find((b) => b.id === id);
  if (id === "new") return <BotEditor />;
  if (id && !bot) return <p>Bot not found.</p>;
  if (bot) return test ? <Results bot={bot} /> : <BotEditor key={bot.revision} bot={bot} />;
  const visible = bots.filter(
    (b) =>
      (filter === "All" || (filter === "Live" ? b.live || b.version > 1 : !b.live)) &&
      (b.draft.name + " " + b.draft.topic).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Bots</h1>
        <p className="mt-0.5 text-muted-foreground">
          {bots.filter((b) => b.live || b.version > 1).length} live, {bots.filter((b) => !b.live).length} draft
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList aria-label="Status">
            {["All", "Live", "Drafts"].map((f) => (
              <TabsTrigger key={f} value={f}>
                {f}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <label className="relative ml-auto w-70 max-w-full max-md:grow">
          <Search size={16} className="absolute top-2.5 left-3" />
          <Input
            aria-label="Search Bots"
            placeholder="Search Bots"
            className="h-9 rounded-full! border-0 bg-track pl-8 text-sm!"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Button
          size="icon"
          variant="outline"
          className="size-9"
          aria-label="Add a Bot"
          onClick={() => nav.navigate("/admin/bots/new")}
        >
          <Plus />
        </Button>
      </div>
      {visible.length ? (
        <Card className="gap-0 divide-y px-4 py-2">
          <div className={columns + " py-2 text-xs text-muted-foreground"}>
            <span>Bot</span>
            {["Added", "Used this week", "Removed"].map((label) => (
              <span key={label} className="hidden text-right xl:block">
                {label}
              </span>
            ))}
            <span className="hidden md:block">Test</span>
            <span>Status</span>
            <span />
          </div>
          {visible.map((b) => (
            <button
              type="button"
              key={b.id}
              aria-label={b.draft.name}
              className={columns + " py-3 text-left hover:bg-muted"}
              onClick={() => nav.navigate("/admin/bots/" + b.id)}
            >
              <span className="flex items-center gap-2">
                <DuckAvatar character={b.draft.character} size={40} />
                <span className="min-w-0 wrap-anywhere">
                  {b.draft.name}
                  <span className="block text-muted-foreground">{b.draft.topic}</span>
                </span>
              </span>
              {["Added", "Used this week", "Removed"].map((label) => (
                <span key={label} className="hidden text-right text-muted-foreground xl:block">
                  –
                </span>
              ))}
              <span className="hidden md:block">
                {b.test && (
                  <span className={b.test.results.every((r) => r.passed) ? "text-green-500" : "text-warning"}>● </span>
                )}
                {testCount(b)}
              </span>
              <span>
                {b.live ? (
                  <>
                    <span className="text-green-500">● </span>Live
                  </>
                ) : (
                  "Draft v" + b.version
                )}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </Card>
      ) : (
        <p>No Bots found.</p>
      )}
    </div>
  );
}
