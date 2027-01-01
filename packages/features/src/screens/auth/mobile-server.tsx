import { serverAddress, serverProblem, type checkServer } from "@duckbot/data";
import { Box, Button, Drawer, DrawerContent, DrawerDescription, DrawerTitle, Icon, Input, Text } from "@duckbot/ui";
import { Check, ChevronRight, Globe, MessageSquare, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface Props {
  current: string;
  defaultServer: string;
  disabled: boolean;
  probe: (origin: string, signal: AbortSignal) => ReturnType<typeof checkServer>;
  select: (origin: string) => Promise<void>;
}

function Address({ detail, label, selected }: { detail: string; label: string; selected?: boolean }) {
  return (
    <>
      <Icon as={selected === undefined || label !== "Duck Bot" ? Globe : MessageSquare} />
      <Box className="flex-1">
        <Text className="font-medium">{label}</Text>
        <Text className="font-normal text-muted-foreground">{detail}</Text>
      </Box>
      {selected && <Icon as={Check} />}
    </>
  );
}

export function MobileServer({ current, defaultServer, disabled, probe, select }: Props) {
  const [step, setStep] = useState<"closed" | "choose" | "add" | "checking" | "confirm" | "switching">("closed");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const checking = step === "checking";
  const switching = step === "switching";
  const confirm = step === "confirm" || switching;
  const choose = step === "choose";
  function close() {
    if (switching) return;
    pending.current?.abort();
    pending.current = null;
    setStep("closed");
    setAddress("");
    setError("");
  }
  async function check(value: string) {
    if (pending.current) return;
    const origin = serverAddress(value);
    setAddress(value);
    if (!origin) {
      setStep("add");
      setError(serverProblem("invalid"));
      return;
    }
    setError("");
    setStep("checking");
    const attempt = new AbortController();
    pending.current = attempt;
    const timer = setTimeout(() => attempt.abort(), 10000);
    const result = await probe(origin, attempt.signal);
    clearTimeout(timer);
    if (pending.current !== attempt) return;
    pending.current = null;
    if (!result.version || attempt.signal.aborted) {
      setError(result.error ?? serverProblem("offline"));
      setStep("add");
      return;
    }
    setVersion(result.version);
    setAddress(origin);
    setStep("confirm");
  }
  async function change() {
    if (current === address) return close();
    setStep("switching");
    try {
      await select(address);
    } catch {
      setError("Could not change servers. Check the address again.");
      setStep("add");
    }
  }
  return (
    <>
      <Button variant="ghost" className="mx-4 mb-2" disabled={disabled} onClick={() => setStep("choose")}>
        {current === defaultServer ? "Use your own server" : current}
      </Button>
      <Drawer
        open={step !== "closed"}
        onOpenChange={(open: boolean) => {
          if (!open) close();
        }}
      >
        <DrawerContent>
          <Box className="gap-4 p-4">
            <Box className="gap-1">
              <DrawerTitle className="font-semibold">
                {choose ? "Choose a server" : confirm ? "Use this server?" : "Add a server"}
              </DrawerTitle>
              <DrawerDescription>
                {choose
                  ? "Your chats live on the server you pick."
                  : confirm
                    ? "Only go on if you know this address."
                    : "Enter the address of your Duck Bot server."}
              </DrawerDescription>
            </Box>
            {choose ? (
              <Box className="rounded-surface border border-border bg-raised shadow-solid-raised">
                <Button
                  variant="ghost"
                  className="h-auto min-h-16 justify-start gap-3 rounded-surface px-3"
                  onClick={() => (current === defaultServer ? close() : void check(defaultServer))}
                >
                  <Address label="Duck Bot" detail={defaultServer} selected={current === defaultServer} />
                </Button>
                {current !== defaultServer && (
                  <Box className="mx-3 min-h-16 flex-row items-center gap-3 border-t border-border">
                    <Address label="My server" detail={current} selected />
                  </Box>
                )}
                <Button
                  variant="ghost"
                  className="mx-3 h-13 justify-start gap-3 rounded-none border-t-border px-0"
                  onClick={() => setStep("add")}
                >
                  <Icon as={Plus} />
                  <Text className="flex-1 font-medium">Type an address</Text>
                  <Icon as={ChevronRight} />
                </Button>
              </Box>
            ) : confirm ? (
              <Box className="min-h-16 flex-row items-center gap-3 rounded-surface border border-border bg-raised px-3 shadow-solid-raised">
                <Address label={address} detail={`Duck Bot ${version}`} />
              </Box>
            ) : (
              <Box className="gap-2">
                <Text className="font-medium">Server address</Text>
                <Input
                  type="url"
                  aria-label="Server address"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://example.com"
                  value={address}
                  disabled={checking}
                  aria-invalid={!!error}
                  onChange={(event: { target: { value: string } }) => {
                    setAddress(event.target.value);
                    setError("");
                  }}
                />
                {error && (
                  <Box role="alert">
                    <Text className="text-xs text-destructive">{error}</Text>
                  </Box>
                )}
              </Box>
            )}
            <Box className="gap-2">
              {confirm ? (
                <Button size="action" loading={switching} onClick={() => void change()}>
                  Use this server
                </Button>
              ) : (
                !choose && (
                  <Button
                    size="action"
                    disabled={!address.trim()}
                    loading={checking}
                    loadingLabel="Checking…"
                    onClick={() => void check(address)}
                  >
                    {error ? "Try again" : "Check"}
                  </Button>
                )
              )}
              <Button size="action" variant="outline" disabled={switching} onClick={close}>
                Cancel
              </Button>
            </Box>
          </Box>
        </DrawerContent>
      </Drawer>
    </>
  );
}
