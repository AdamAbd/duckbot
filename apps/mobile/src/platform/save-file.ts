import { StorageAccessFramework, writeAsStringAsync, deleteAsync } from "expo-file-system/legacy";
import { Platform, Share } from "react-native";

export async function saveFile(file: { filename: string; mimeType: string; content: string }) {
  if (Platform.OS === "ios") {
    const result = await Share.share({ message: file.content, title: file.filename });
    return result.action === Share.sharedAction;
  }
  const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!folder.granted) return false;
  const stem = file.filename.replace(/\.(md|json)$/i, "").replace(/[/\\]/g, "_");
  const uri = await StorageAccessFramework.createFileAsync(folder.directoryUri, stem, file.mimeType);
  try {
    await writeAsStringAsync(uri, file.content);
    return true;
  } catch {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
    throw new Error("Could not save the file.");
  }
}
