import { usePlatform } from "@duckbot/data";
import { Button } from "@duckbot/ui";
import type { UploadFilesProps } from "./upload-files.types";
export function UploadFiles({ pending, onChoose }: UploadFilesProps) {
  const { pickChatFiles } = usePlatform();
  return (
    <Button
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
      Choose a .zip file
    </Button>
  );
}
