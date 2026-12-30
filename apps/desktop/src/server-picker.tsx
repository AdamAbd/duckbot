import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@duckbot/ui";
import { invoke } from "@tauri-apps/api/core";
import { useRef, useState } from "react";
import { normalizeApiUrl, PRODUCTION_API_URL } from "./config";
import { COMMANDS } from "./platform/commands";

const invalid = "This address is not a Duck Bot server";
function problem(reason: unknown) {
  if (reason === "invalid") return invalid;
  if (reason === "old") return "Update your server first";
  if (reason === "app") return "Update Duck Bot first";
  return "No answer";
}

export function ServerPicker({ current, disabled }: { current: string; disabled: boolean }) {
  const [step, setStep] = useState<"closed" | "choose" | "add" | "checking" | "confirm" | "switching">("closed");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const attempt = useRef(0);
  const checking = step === "checking";
  const switching = step === "switching";
  const confirm = step === "confirm" || switching;

  function close() {
    if (switching) return;
    attempt.current++;
    if (checking || confirm) void invoke(COMMANDS.cancelServer).catch(() => {});
    setStep("closed");
    setError("");
    setAddress("");
  }

  async function check(value: string) {
    setAddress(value);
    const origin = normalizeApiUrl(value);
    if (!origin || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value.trim())) {
      setError(invalid);
      setStep("add");
      return;
    }
    const id = ++attempt.current;
    setError("");
    setStep("checking");
    try {
      await invoke(COMMANDS.checkServer, { address: origin });
      if (attempt.current !== id) return;
      setAddress(origin);
      setStep("confirm");
    } catch (reason) {
      if (attempt.current !== id) return;
      setError(problem(reason));
      setStep("add");
    }
  }

  async function useServer() {
    if (current === address) return close();
    setStep("switching");
    try {
      localStorage.clear();
      sessionStorage.clear();
      await invoke(COMMANDS.useServer, { address });
    } catch {
      setError("Could not change servers. Check the address again.");
      setStep("add");
    }
  }

  if (/Macintosh|Windows/.test(navigator.userAgent)) return null;
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className="relative z-10 ml-auto max-w-[60%] truncate text-xs font-normal text-muted-foreground hover:underline"
        onClick={() => setStep("choose")}
      >
        {current === PRODUCTION_API_URL ? "Use your own server" : current}
      </button>
      <Dialog
        open={step !== "closed"}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="sm:max-w-[440px]" closeDisabled={switching}>
          <DialogHeader>
            <DialogTitle>
              {step === "choose" ? "Choose a server" : confirm ? "Use this server?" : "Add a server"}
            </DialogTitle>
            <DialogDescription>
              {step === "choose"
                ? "You sign in to one server at a time."
                : confirm
                  ? "Only sign in if you trust this address. Duck Bot restarts and removes the current Pairing."
                  : "Enter the address of your Duck Bot server."}
            </DialogDescription>
          </DialogHeader>
          {step === "choose" ? (
            <div className="grid gap-1">
              <div className="break-all rounded-lg bg-muted px-3 py-2">
                <span className="block text-xs text-muted-foreground">Current server</span>
                {current}
              </div>
              {current !== PRODUCTION_API_URL && (
                <Button variant="ghost" className="justify-start" onClick={() => void check(PRODUCTION_API_URL)}>
                  Duck Bot server
                </Button>
              )}
              <Button variant="ghost" className="justify-start" onClick={() => setStep("add")}>
                Add a server
              </Button>
            </div>
          ) : confirm ? (
            <>
              <p className="select-text rounded-lg border p-3 font-medium break-all">{address}</p>
              <DialogFooter>
                <Button disabled={switching} variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button loading={switching} onClick={() => void useServer()}>
                  Use this server
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!checking) void check(address);
              }}
            >
              <div className="grid gap-2">
                <label htmlFor="server-address">Server address</label>
                <Input
                  id="server-address"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://example.com"
                  value={address}
                  readOnly={checking}
                  aria-invalid={!!error}
                  aria-describedby={error ? "server-error" : undefined}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    setError("");
                  }}
                />
                {error && (
                  <p id="server-error" role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!address.trim()} loading={checking} loadingLabel="Checking…">
                  {error ? "Try again" : "Check"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
