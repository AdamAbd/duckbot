import { StorageAccessFramework, cacheDirectory, writeAsStringAsync, deleteAsync } from "expo-file-system/legacy";
import { Platform, Share } from "react-native";

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cannot read this file."));
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

/** The share sheet of iOS takes a file only from the disk. */
async function shareBytes(name: string, base64: string) {
  const uri = `${cacheDirectory}${encodeURIComponent(name)}`;
  try {
    await writeAsStringAsync(uri, base64, { encoding: "base64" });
    return (await Share.share({ url: uri })).action === Share.sharedAction;
  } finally {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

export async function saveFile(file: { filename: string; mimeType: string; content: string | Blob }) {
  const { content } = file;
  const base64 = typeof content === "string" ? null : await toBase64(content);
  if (Platform.OS === "ios") {
    if (typeof content !== "string") return shareBytes(file.filename, base64 ?? "");
    const result = await Share.share({ message: content, title: file.filename });
    return result.action === Share.sharedAction;
  }
  const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!folder.granted) return false;
  const stem = file.filename.replace(/\.(md|json|txt|csv|pdf|png|jpe?g|webp)$/i, "").replace(/[/\\]/g, "_");
  const uri = await StorageAccessFramework.createFileAsync(folder.directoryUri, stem, file.mimeType);
  try {
    if (typeof content === "string") await writeAsStringAsync(uri, content);
    else await writeAsStringAsync(uri, base64 ?? "", { encoding: "base64" });
    return true;
  } catch {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
    throw new Error("Could not save the file.");
  }
}
