import { useState } from "react";
import { useChangeCatalog } from "@duckbot/data";
import type { AdminSkill } from "@duckbot/domain";
import { ActionDialog, Button, Card, Input } from "@duckbot/ui";

export function TurnOff({ entry, close }: { entry: AdminSkill; close: () => void }) {
  const [open, setOpen] = useState(false);
  const [stop, setStop] = useState(false);
  const [reason, setReason] = useState("");
  const change = useChangeCatalog();
  const { id, revision } = entry;
  const off = entry.status === "off";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="max-md:h-11 max-md:px-5"
        onClick={() => {
          setStop(off);
          setReason("");
          change.reset();
          setOpen(true);
        }}
      >
        {off ? "Stop for everyone" : "Turn off"}
      </Button>
      <ActionDialog
        wide
        open={open}
        onOpenChange={setOpen}
        title={`Turn off ${entry.name}?`}
        danger={stop}
        error={change.error?.message}
        primaryAction={{
          label: stop ? "Stop for everyone" : "Turn off",
          disabled: stop && !reason.trim(),
          loading: change.isPending,
          onAction: () =>
            change.mutate(
              stop ? { action: "stop", id, revision, reason: reason.trim() } : { action: "hide", id, revision },
              { onSuccess: close },
            ),
        }}
      >
        <Card className="gap-3 p-3 max-md:shadow-none">
          {!off ? (
            <label className="flex items-start gap-3">
              <input
                type="radio"
                className="md:mt-1 max-md:mt-0.5 size-4 max-md:shrink-0 accent-primary"
                name="scope"
                disabled={change.isPending}
                checked={!stop}
                onChange={() => setStop(false)}
              />
              <span className="font-medium">
                Turn off for new Users
                <span className="block text-sm font-normal text-muted-foreground">
                  New Users can’t add it. Users who have it keep it.
                </span>
              </span>
            </label>
          ) : null}
          <label className="flex items-start gap-3">
            <input
              type="radio"
              className="md:mt-1 max-md:mt-0.5 size-4 max-md:shrink-0 accent-primary"
              name="scope"
              disabled={change.isPending}
              checked={stop}
              onChange={() => setStop(true)}
            />
            <span className="font-medium">
              Stop for everyone
              <span className="block text-sm font-normal text-muted-foreground">
                For a dangerous Skill. No Bot can use it from now on.
              </span>
            </span>
          </label>
        </Card>
        {stop ? (
          <label className="grid gap-2 font-medium">
            Reason that Users see
            <Input
              className="rounded-full! text-sm! font-normal"
              required
              maxLength={240}
              disabled={change.isPending}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        ) : null}
      </ActionDialog>
    </>
  );
}
