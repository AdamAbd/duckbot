import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  getDocumentAsync: vi.fn(),
  getInfoAsync: vi.fn(),
}));

vi.mock("expo-document-picker", () => ({
  getDocumentAsync: mocks.getDocumentAsync,
}));

vi.mock("expo-file-system/legacy", () => ({
  getInfoAsync: mocks.getInfoAsync,
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: vi.fn(),
    createFileAsync: vi.fn(),
  },
  writeAsStringAsync: vi.fn(),
  deleteAsync: vi.fn(),
}));

vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "0.1.0" } },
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
    mocks.getInfoAsync.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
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
    const files = await platform.pickChatFiles!();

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
    const files = await platform.pickChatFiles!();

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
    const files = await platform.pickChatFiles!();

    expect(files[0]?.size).toBe(8);
  });
});
