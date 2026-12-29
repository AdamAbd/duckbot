import { StorageAccessFramework, cacheDirectory, writeAsStringAsync, deleteAsync } from "expo-file-system/legacy";
import { Platform, Share } from "react-native";

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cannot read this file."));
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

/** The share sheet of iOS takes a file only from the disk. */
async function shareBytes(filename: string, base64: string) {
  const dot = filename.lastIndexOf(".");
  // A name on the disk has at most 255 bytes.
  const name = dot > 0 ? [...filename.slice(0, dot)].slice(0, 50).join("") + filename.slice(dot, dot + 10) : "file";
  const uri = `${cacheDirectory}${encodeURIComponent(name)}`;
  try {
    await writeAsStringAsync(uri, base64, { encoding: "base64" });
    return (await Share.share({ url: uri })).action === Share.sharedAction;
  } finally {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

export async function saveFile(file: { filename: string; mimeType: string; content: string | Blob }) {
  const text = typeof file.content === "string";
  const data = typeof file.content === "string" ? file.content : await toBase64(file.content);
  if (Platform.OS === "ios") {
    if (!text) return shareBytes(file.filename, data);
    const result = await Share.share({ message: data, title: file.filename });
    return result.action === Share.sharedAction;
  }
  const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!folder.granted) return false;
  const stem = file.filename.replace(/\.(md|json|txt|csv|pdf|png|jpe?g|webp)$/i, "").replace(/[/\\]/g, "_");
  const uri = await StorageAccessFramework.createFileAsync(folder.directoryUri, stem, file.mimeType);
  try {
    if (text) await writeAsStringAsync(uri, data);
    else await writeAsStringAsync(uri, data, { encoding: "base64" });
    return true;
  } catch {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
    throw new Error("Could not save the file.");
  }
}
