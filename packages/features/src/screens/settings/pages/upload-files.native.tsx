import { usePlatform } from "@duckbot/data";
import { Box, Button, ListSection } from "@duckbot/ui";
import type { UploadFilesProps } from "./upload-files.types";
export function UploadFiles({ pending, onChoose }: UploadFilesProps) {
  const { pickChatFiles } = usePlatform();
  return (
    <Box className="gap-6">
      <ListSection
        items={[{ id: "archive", title: "A .zip file with a SKILL.md", description: "Up to 50 files and 1 MB." }]}
      />
      <Button
        size="action"
        disabled={!pickChatFiles || pending}
        onClick={() => {
          if (pickChatFiles)
            onChoose(
              pickChatFiles("files").then((files) =>
                files.map((file) => ({ path: file.name, size: file.size, read: file.readBase64 })),
              ),
              false,
            );
        }}
      >
        Choose file
      </Button>
    </Box>
  );
}
