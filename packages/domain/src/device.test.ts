import { expect, it } from "vite-plus/test";
import { cleanDeviceName, NameDeviceInput } from "./device";

it("keeps a normal name, and removes control characters and long text", () => {
  expect(cleanDeviceName("Alex’s MacBook Pro")).toBe("Alex’s MacBook Pro");
  expect(cleanDeviceName("  Pixel\u0000\n9\u202e evil\u200b ")).toBe("Pixel 9 evil");
  expect(Array.from(cleanDeviceName("📱".repeat(100)))).toHaveLength(60);
  expect(cleanDeviceName("\u0007\u200f")).toBe("");
});

it("accepts only an app, with a name of limited length", () => {
  expect(NameDeviceInput.parse({ app: "android", name: "Pixel\t9" })).toEqual({ app: "android", name: "Pixel 9" });
  expect(NameDeviceInput.safeParse({ app: "web", name: "x" }).success).toBe(false);
  expect(NameDeviceInput.safeParse({ app: "ios", name: "x".repeat(1001) }).success).toBe(false);
});
