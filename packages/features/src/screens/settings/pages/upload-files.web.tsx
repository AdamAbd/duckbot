import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  ListSection,
  useIsMobile,
} from "@duckbot/ui";
import { useHeaderAction } from "../header";
import { Upload } from "lucide-react";
import { useRef } from "react";
import { SkillSelectionError, type UploadFilesProps } from "./upload-files.types";

const links = "Remove links and special files from this Skill.";

function selected(file: File, path = file.webkitRelativePath || file.name) {
  return {
    path,
    size: file.size,
    read: async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(text);
    },
  };
}
function folderFile(file: File, path: string, root: string) {
  if (
    !root ||
    !path.startsWith(root + "/") ||
    !path.endsWith("/" + file.name) ||
    path.includes("\\") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new SkillSelectionError(links);
  return selected(file, path);
}

async function picked(files: File[], folder: boolean) {
  if (!folder) return files.map((file) => selected(file));
  const root = files[0]?.webkitRelativePath?.split("/")[0] ?? "";
  return files.map((file) => folderFile(file, file.webkitRelativePath, root));
}

async function directory(root: FileSystemEntry) {
  const files: ReturnType<typeof selected>[] = [];
  const queue = [root];
  while (queue.length) {
    const entry = queue.pop()!;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      files.push(folderFile(file, entry.fullPath.slice(1), root.name));
      if (files.length > 50) throw new SkillSelectionError("Choose up to 50 files.");
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        queue.push(...batch);
      }
    } else throw new SkillSelectionError(links);
  }
  return files;
}
export function UploadFiles({ pending, onChoose }: UploadFilesProps) {
  const narrow = useIsMobile();
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  useHeaderAction(
    narrow
      ? {
          label: "Choose file",
          variant: "default",
          narrowBottom: true,
          disabled: pending,
          onAction: () => zip.current?.click(),
        }
      : null,
  );
  const choose = (input: HTMLInputElement, isFolder: boolean) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    onChoose(picked(files, isFolder), isFolder);
  };
  return (
    <div
      className={
        narrow
          ? ""
          : "flex flex-col items-center gap-3 rounded-xl border border-dashed border-muted-foreground px-5 py-9 text-center text-sm"
      }
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (pending) return;
        const entry = event.dataTransfer.items[0]?.webkitGetAsEntry?.();
        if (entry && !entry.isDirectory && !entry.isFile)
          onChoose(Promise.reject(new SkillSelectionError(links)), false);
        else if (entry?.isDirectory && event.dataTransfer.items.length === 1) onChoose(directory(entry), true);
        else onChoose(Promise.resolve(Array.from(event.dataTransfer.files, (file) => selected(file))), false);
      }}
    >
      {narrow ? (
        <ListSection
          items={[
            {
              id: "archive",
              title: "A .zip file with a SKILL.md",
              description: "Up to 50 files and 1 MB.",
              actions: (
                <Button variant="outline" size="sm" disabled={pending} onClick={() => folder.current?.click()}>
                  Choose folder
                </Button>
              ),
            },
          ]}
        />
      ) : (
        <>
          <Icon as={Upload} className="size-5" />
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">Drop a folder or a .zip file here</span>
            <span className="text-muted-foreground">It needs a SKILL.md file. Up to 50 files and 1 MB.</span>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="sm" disabled={pending}>
                  Choose files
                </Button>
              }
            />
            <DropdownMenuContent align="center">
              <DropdownMenuItem onSelect={() => folder.current?.click()}>Choose folder</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => zip.current?.click()}>Choose .zip file</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      <input
        ref={folder}
        aria-label="Skill folder"
        type="file"
        hidden
        multiple
        {...{ webkitdirectory: "" }}
        onChange={(e) => choose(e.currentTarget, true)}
      />
      <input
        ref={zip}
        aria-label="Skill archive"
        type="file"
        hidden
        accept=".zip"
        onChange={(e) => choose(e.currentTarget, false)}
      />
    </div>
  );
}
