import { ApiError, useApiClient } from "@duckbot/data";
import { Box, PLATFORM, Switch, Text, toast } from "@duckbot/ui";
import { useState } from "react";
import type { ConfirmIdentity } from "../confirm-identity";
import { MaskedField, errorMessage, useMaskedValue } from "../parts";
import { FormDialog } from "../unsaved";

/** Both passwords stay in their fields after an error, so the User corrects only the wrong one. */
export function ChangePasswordDialog({ confirm, onClose }: { confirm: ConfirmIdentity; onClose: () => void }) {
  const api = useApiClient();
  const current = useMaskedValue();
  const next = useMaskedValue();
  const [logOutOthers, setLogOutOthers] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field?: "current" | "next"; text: string } | null>(null);
  const ready = current.typed && next.ready;

  const save = async () => {
    if (saving || !ready) return;
    const input = { currentPassword: current.read(), newPassword: next.read(), logOutOthers };
    if (input.newPassword.length > 128) return setError({ field: "next", text: "Use 128 characters or fewer." });
    setSaving(true);
    setError(null);
    try {
      if (await confirm.run("password", () => api.changePassword(input))) {
        toast.success("Password changed", logOutOthers ? { description: "Your other devices are logged out." } : {});
        return onClose();
      }
    } catch (problem) {
      const wrong = problem instanceof ApiError && problem.details.reason === "wrong_password";
      setError({
        ...(wrong ? { field: "current" as const } : {}),
        text: wrong && (PLATFORM as string) === "web" ? "This password is not correct." : errorMessage(problem),
      });
    }
    setSaving(false);
  };
  const errorOf = (field?: "current" | "next") => (error && error.field === field ? error.text : null);

  return (
    <FormDialog
      wide
      unsaved={current.typed || next.typed}
      onClose={onClose}
      title="Change password"
      error={errorOf()}
      primaryAction={{
        label: "Change password",
        disabled: !ready,
        // Not while `Confirm it's you` is open: its answer can be `Cancel`.
        loading: saving && !confirm.asking,
        loadingLabel: "Changing…",
        onAction: () => void save(),
      }}
    >
      <MaskedField
        id="current-password"
        label="Current password"
        placeholder="Current password"
        autoComplete="current-password"
        masked={current}
        autoFocus
        error={errorOf("current")}
        onEnter={() => void save()}
      />
      <MaskedField
        id="new-password"
        label="New password"
        placeholder="At least 8 characters"
        autoComplete="new-password"
        masked={next}
        error={errorOf("next")}
        onEnter={() => void save()}
      />
      <Box className="flex flex-row items-center justify-between gap-3">
        <Text>Log out my other devices</Text>
        <Switch
          aria-label="Log out my other devices"
          checked={logOutOthers}
          disabled={saving}
          onCheckedChange={setLogOutOthers}
        />
      </Box>
      {confirm.dialog}
    </FormDialog>
  );
}
