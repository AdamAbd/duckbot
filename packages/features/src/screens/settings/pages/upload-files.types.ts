export class SkillSelectionError extends Error {}

export interface UploadFilesProps {
  pending: boolean;
  onChoose: (
    selection: Promise<Array<{ path: string; size: number; read: () => Promise<string> }>>,
    folder: boolean,
  ) => void;
}
