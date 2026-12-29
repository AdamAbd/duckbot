import { useAccountPicture } from "@duckbot/data";
import { useBlobUrl } from "../screens/chat/file-content";

/** The address of the account picture for an image element. `undefined`: the initials show. */
export function useAccountPictureUrl(): string | undefined {
  return useBlobUrl(useAccountPicture().data);
}
