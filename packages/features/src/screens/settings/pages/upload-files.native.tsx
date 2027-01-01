import { usePlatform } from "@duckbot/data";
import { ListSection } from "@duckbot/ui";
import { useHeaderAction } from "../header";
import type { UploadFilesProps } from "./upload-files.types";

export function UploadFiles({ pending, onChoose }: UploadFilesProps) {
  const { pickSkillArchive } = usePlatform();
  useHeaderAction({
    label: "Choose file",
    narrowBottom: true,
    disabled: !pickSkillArchive || pending,
    onAction: () => {
      if (pickSkillArchive)
        onChoose(
          pickSkillArchive().then((file) =>
            file ? [{ path: file.name, size: file.size, read: file.readBase64 }] : [],
          ),
          false,
        );
    },
  });
  return (
    <ListSection
      items={[{ id: "archive", title: "A .zip file with a SKILL.md", description: "Up to 50 files and 1 MB." }]}
    />
  );
}
