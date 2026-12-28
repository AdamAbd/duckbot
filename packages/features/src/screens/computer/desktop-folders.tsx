import {
  Box,
  Button,
  Icon,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  InlineEmpty,
} from "@duckbot/ui";
import { Folder } from "lucide-react";
import { useState } from "react";
import { displayPath, useBridge } from "./bridge";

const READ_WRITE = "read-write";
const NO_ACCESS = "none";

/**
 * Folders (F3), Desktop app only: "Only here, in the Desktop app. Choose what your Bots can open
 * on <device>." Each allowed folder is `Read and write`; choosing `No access` removes it
 * (`removeFolder`). `Add folder` opens the native picker (`addFolder`); the WebView never sends a
 * path. On web and mobile this renders nothing: folder access is never set there.
 */
export function DesktopFolders() {
  const local = useBridge();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!local) return null;
  const { bridge, status } = local;
  const folders = status?.folders ?? [];
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    void fn()
      .then(() => bridge.status())
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <Box className="flex flex-col gap-4">
      <Box className="flex flex-col gap-1">
        <Text as="h3" className="text-2xl font-medium">
          Folders
        </Text>
        <Text className="text-sm text-muted-foreground">
          {`Only here, in the Desktop app. Choose what your Bots can open on ${status?.deviceName ?? "this Desktop"}.`}
        </Text>
      </Box>
      {folders.length === 0 ? (
        <InlineEmpty
          title="No access"
          description="Bots can chat in private folders. Allow a project to work on its files."
        />
      ) : (
        <ListSection
          legend={status?.deviceName}
          items={folders.map((f) => ({
            id: f.id,
            media: <Icon as={Folder} className="size-4" />,
            title: f.name,
            description: displayPath(f.path),
            actions: (
              <Select
                value={READ_WRITE}
                disabled={busy}
                onValueChange={(v: string) => {
                  if (v === NO_ACCESS) run(() => bridge.removeFolder(f.id));
                }}
              >
                <SelectTrigger size="sm" aria-label={`Access to ${f.name}`} className="rounded-control">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  <SelectItem value={READ_WRITE}>Read and write</SelectItem>
                  <SelectItem value={NO_ACCESS}>No access</SelectItem>
                </SelectContent>
              </Select>
            ),
          }))}
        />
      )}
      <Box className="flex flex-row">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => bridge.addFolder())}>
          Add folder
        </Button>
      </Box>
      {failed ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">Could not change the folder access. Try again.</Text>
        </Box>
      ) : null}
    </Box>
  );
}
