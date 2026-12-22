// Build an Android APK without EAS:
//   - Debug (requires Metro): `vp run mobile#apk`
//   - Standalone arm64 (embeds JS bundle, signed with debug keystore, for WasmDroid):
//     `vp run mobile#apk:standalone` or `bun scripts/build-apk.mjs --standalone`
// 1. `expo prebuild` (CNG) creates android/ when missing.
// 2. Gradle `assembleDebug` or `assembleRelease` with capped memory and no daemon.
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = new Set(process.argv.slice(2));
const standalone = args.has("--standalone") || args.has("--release");

function resolveAndroidSdk() {
  const fromEnv = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (fromEnv) return fromEnv;
  const candidates = [
    "/opt/android-sdk",
    "/usr/lib/android-sdk",
    join(homedir(), "Android/Sdk"),
    join(homedir(), "Library/Android/sdk"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return join(homedir(), "Library/Android/sdk");
}

const sdk = resolveAndroidSdk();
const env = {
  ...process.env,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  NODE_ENV: standalone ? "production" : "development",
};
const run = (cmd, cmdArgs, cwd = root) => execFileSync(cmd, cmdArgs, { cwd, env, stdio: "inherit" });

if (!existsSync(join(root, "android"))) {
  run("bunx", ["expo", "prebuild", "--platform", "android", "--no-install"]);
}

writeFileSync(join(root, "android/local.properties"), `sdk.dir=${sdk}\n`);

const gradleArgs = standalone
  ? [
      "assembleRelease",
      "--no-daemon",
      "--console=plain",
      "-PreactNativeArchitectures=arm64-v8a",
      "-Pandroid.enableMinifyInReleaseBuilds=false",
    ]
  : ["assembleDebug", "--no-daemon", "--console=plain"];

run("./gradlew", gradleArgs, join(root, "android"));

const apkRelPath = standalone
  ? "android/app/build/outputs/apk/release/app-release.apk"
  : "android/app/build/outputs/apk/debug/app-debug.apk";
const apkAbsPath = join(root, apkRelPath);
console.log(`APK: ${apkAbsPath}`);
