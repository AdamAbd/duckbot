// Debug APK for a USB device, no EAS: `vp run mobile#apk`.
// 1. `expo prebuild` (CNG) creates android/ when missing. 2. Gradle `assembleDebug` with capped memory.
// Output: android/app/build/outputs/apk/debug/app-debug.apk. Install: `adb install -r <apk>`.
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Library/Android/sdk");
const env = { ...process.env, ANDROID_HOME: sdk, NODE_ENV: "development" };
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, env, stdio: "inherit" });

if (!existsSync(join(root, "android"))) run("bunx", ["expo", "prebuild", "--platform", "android", "--no-install"]);
writeFileSync(join(root, "android/local.properties"), `sdk.dir=${sdk}\n`);
run("./gradlew", ["assembleDebug", "--no-daemon", "--console=plain"], join(root, "android"));
console.log(`APK: ${join(root, "android/app/build/outputs/apk/debug/app-debug.apk")}`);
