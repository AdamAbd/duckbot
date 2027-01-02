import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  getDocumentAsync: vi.fn(),
  getInfoAsync: vi.fn(),
  readAsStringAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
}));

vi.mock("expo-image-picker", () => ({
  launchCameraAsync: mocks.launchCameraAsync,
  launchImageLibraryAsync: mocks.launchImageLibraryAsync,
  requestCameraPermissionsAsync: mocks.requestCameraPermissionsAsync,
}));

vi.mock("expo-document-picker", () => ({
  getDocumentAsync: mocks.getDocumentAsync,
}));

vi.mock("expo-file-system/legacy", () => ({
  getInfoAsync: mocks.getInfoAsync,
  readAsStringAsync: mocks.readAsStringAsync,
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: vi.fn(),
    createFileAsync: vi.fn(),
  },
  writeAsStringAsync: vi.fn(),
  deleteAsync: vi.fn(),
}));

vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "0.1.0" }, deviceName: "Pixel 9" },
}));

vi.mock("expo-linking", () => ({
  openURL: vi.fn(),
  getInitialURL: vi.fn(async () => null),
  addEventListener: vi.fn(() => ({ remove: vi.fn() })),
}));

vi.mock("expo-notifications", () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(async () => ({ granted: false })),
  scheduleNotificationAsync: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItem: vi.fn(() => null),
  setItem: vi.fn(),
  deleteItemAsync: vi.fn(async () => {}),
}));

vi.mock("react-native", () => ({
  NativeModules: {},
  Platform: { OS: "android" },
  Share: { share: vi.fn(), sharedAction: "sharedAction" },
}));

vi.mock("./phone-push", () => ({
  createPhonePush: () => ({}),
}));

vi.mock("./token-store", () => ({
  createSecureTokenStore: () => ({}),
}));

import { createMobilePlatform } from "./mobile-platform";

describe("createMobilePlatform.pickChatFiles", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mocks.getDocumentAsync.mockReset();
    mocks.launchCameraAsync.mockReset();
    mocks.requestCameraPermissionsAsync.mockReset();
    mocks.getInfoAsync.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns the exported photo before reading bytes and uses Android to encode each attempt", async () => {
    const uri = "file:///cache/export.jpg";
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri, fileName: "arrow.jpg", mimeType: "image/jpeg", fileSize: 55 }],
    });
    mocks.getInfoAsync.mockResolvedValue({ exists: true, size: 42 });
    mocks.readAsStringAsync.mockResolvedValue("YWJj");
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Unexpected Blob copy"));
    const [file] = await createMobilePlatform().pickChatFiles!("photos");
    expect(file).toMatchObject({ previewUri: uri, size: 42 });
    expect(mocks.readAsStringAsync).not.toHaveBeenCalled();
    expect(await file!.readBase64()).toBe("YWJj");
    expect(await file!.readBase64()).toBe("YWJj");
    expect(mocks.readAsStringAsync).toHaveBeenCalledWith(uri, { encoding: "base64" });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("includes markdown/csv MIME types and returns previewUri", async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: "file:///cache/photo.png",
          name: "photo.png",
          size: 1234,
          mimeType: "image/png",
        },
      ],
    });

    const platform = createMobilePlatform();
    const files = await platform.pickChatFiles!("files");

    expect(mocks.getDocumentAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        type: expect.arrayContaining(["text/markdown", "text/csv", "text/comma-separated-values"]),
      }),
    );
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      name: "photo.png",
      size: 1234,
      type: "image/png",
      previewUri: "file:///cache/photo.png",
    });
    expect(mocks.getInfoAsync).not.toHaveBeenCalled();
  });

  it("falls back to getInfoAsync when Android SAF returns asset.size == null", async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: "content://com.android.providers.downloads/document/42",
          name: "notes.md",
          size: undefined,
          mimeType: "text/markdown",
        },
      ],
    });
    mocks.getInfoAsync.mockResolvedValue({ exists: true, size: 512 });

    const platform = createMobilePlatform();
    const files = await platform.pickChatFiles!("files");

    expect(mocks.getInfoAsync).toHaveBeenCalledWith("content://com.android.providers.downloads/document/42");
    expect(files[0]?.size).toBe(512);
    expect(files[0]?.previewUri).toBe("content://com.android.providers.downloads/document/42");
  });

  it("falls back to blob.size when both asset.size and getInfoAsync omit size", async () => {
    mocks.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: "content://com.android.providers.downloads/document/99",
          name: "data.csv",
          size: null,
          mimeType: "text/csv",
        },
      ],
    });
    mocks.getInfoAsync.mockResolvedValue({ exists: false });
    globalThis.fetch = vi.fn(async () => ({
      blob: async () => new Blob(["a,b\n1,2\n"], { type: "text/csv" }),
    })) as unknown as typeof fetch;

    const platform = createMobilePlatform();
    const files = await platform.pickChatFiles!("files");

    expect(files[0]?.size).toBe(8);
  });

  it("gets photos without a permission, and gives a name to a photo that has none", async () => {
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: "file:///cache/a.jpg", fileName: "beach.jpg", fileSize: 10, mimeType: "image/jpeg" },
        { uri: "file:///cache/b.png", fileName: null, fileSize: 20, mimeType: "image/png" },
      ],
    });
    mocks.getInfoAsync
      .mockResolvedValueOnce({ exists: true, size: 10 })
      .mockResolvedValueOnce({ exists: true, size: 20 });
    const files = await createMobilePlatform().pickChatFiles!("photos");
    expect(files).toMatchObject([
      { name: "beach.jpg", size: 10, type: "image/jpeg", previewUri: "file:///cache/a.jpg" },
      { name: "photo-2.png", size: 20, type: "image/png" },
    ]);
    expect(mocks.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  });

  it.each(["camera", "photos"] as const)("uses the exported image size for %s", async (from) => {
    mocks.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    const pick = from === "camera" ? mocks.launchCameraAsync : mocks.launchImageLibraryAsync;
    pick.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///cache/export.png", fileName: "duck.png", fileSize: 67083, mimeType: "image/png" }],
    });
    mocks.getInfoAsync.mockResolvedValue({ exists: true, size: 67185 });
    const files = await createMobilePlatform().pickChatFiles!(from);
    expect(files[0]?.size).toBe(67185);
  });

  it("tells when the User refuses the camera, and does not open it", async () => {
    mocks.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    await expect(createMobilePlatform().pickChatFiles!("camera")).rejects.toMatchObject({
      name: "PickPermissionError",
      source: "camera",
    });
    expect(mocks.launchCameraAsync).not.toHaveBeenCalled();
    mocks.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    mocks.launchCameraAsync.mockResolvedValue({ canceled: true });
    expect(await createMobilePlatform().pickChatFiles!("camera")).toEqual([]);
  });

  it("has the app and the name of the phone for `Where you're logged in`", async () => {
    expect(await createMobilePlatform().thisDevice!()).toEqual({ app: "android", name: "Pixel 9" });
  });
});

it("lets Android select one Skill archive without allowing ZIP attachments in chat", async () => {
  mocks.getDocumentAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///cache/review.zip", name: "review.zip", size: 244, mimeType: "application/zip" }],
  });
  const platform = createMobilePlatform();
  const file = await platform.pickSkillArchive!();
  expect(mocks.getDocumentAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      multiple: false,
      type: expect.arrayContaining(["application/zip"]),
    }),
  );
  expect(file?.name).toBe("review.zip");
  mocks.getDocumentAsync.mockResolvedValue({ canceled: true });
  expect(await platform.pickSkillArchive!()).toBeNull();
  await platform.pickChatFiles!("files");
  expect(mocks.getDocumentAsync.mock.lastCall?.[0].type).not.toContain("application/zip");
});

it("uses the selected address and keeps Firebase registration on the built-in server", async () => {
  const tokens = { getToken: vi.fn(), setToken: vi.fn(), clearToken: vi.fn() };
  const own = createMobilePlatform({ origin: "https://own.test", scope: "server.1.", tokens });
  expect(own.tokens).toBe(tokens);
  expect((await own.appInfo()).apiBaseUrl).toBe("https://own.test");
  expect(own.phonePush).toBeUndefined();
  expect(createMobilePlatform().phonePush).toBeDefined();
});

it("hides Live Call on an APK without WebRTC", () => {
  expect(createMobilePlatform().prepareLiveCall).toBeUndefined();
});
