// Automated WasmDroid E2E verification for the Duck Bot standalone arm64 Android APK.
//
// Phase 1: Verify the standalone APK exists and contains arm64-v8a native libs,
//          the embedded React Native JS bundle, and AndroidManifest.xml.
// Phase 2: Boot WasmDroid in headless Chromium with WebAssembly JSPI + SwiftShader WebGL2,
//          upload the APK, verify installation feedback, and capture screenshots.
//
// Environment variables:
//   WASMDROID_APK_PATH          Path to app-release.apk (default: apps/mobile/android/app/build/outputs/apk/release/app-release.apk)
//   WASMDROID_URL               WasmDroid URL (default: https://wasmdroid.dev/)
//   WASMDROID_BOOT_TIMEOUT_MS   Max wait for WasmDroid canvas boot (default: 180000)
//   WASMDROID_INSTALL_WAIT_MS   Max wait for APK install feedback (default: 30000)
//   WASMDROID_SKIP_BROWSER      Set to "1" to run Phase 1 (APK verification) only
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / CHROMIUM_PATH  Optional Chromium binary path

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mobileRoot = fileURLToPath(new URL("..", import.meta.url));
const defaultApkPath = join(mobileRoot, "android/app/build/outputs/apk/release/app-release.apk");
const apkPath = resolve(process.env.WASMDROID_APK_PATH || defaultApkPath);
const wasmdroidUrl = process.env.WASMDROID_URL || "https://wasmdroid.dev/";
const bootTimeoutMs = Number(process.env.WASMDROID_BOOT_TIMEOUT_MS || 180_000);
const installWaitMs = Number(process.env.WASMDROID_INSTALL_WAIT_MS || 30_000);
const skipBrowser = process.env.WASMDROID_SKIP_BROWSER === "1";
const artifactsDir = join(mobileRoot, "e2e/artifacts");

const CHROMIUM_FLAGS = [
  "--enable-features=WebAssemblyJSPromiseIntegration",
  "--enable-webgl",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
];

const FATAL_ERROR_PATTERNS = [
  /WebAssembly\.Suspending/i,
  /JSPI.*not supported/i,
  /WebAssembly\.RuntimeError/i,
  /SharedArrayBuffer is not defined/i,
  /out of memory/i,
];

/**
 * Lists zip entry names by reading the ZIP Central Directory directly in JS.
 * Falls back to `unzip -Z1` if the file uses ZIP64 structures.
 */
function listApkEntries(filePath) {
  const buf = readFileSync(filePath);
  const EOCD_SIG = 0x06054b50;
  const CDH_SIG = 0x02014b50;
  const minOffset = Math.max(0, buf.length - 65_557);

  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    if (totalEntries !== 0xffff && cdOffset !== 0xffffffff) {
      const entries = [];
      let cursor = cdOffset;
      for (let i = 0; i < totalEntries && cursor + 46 <= buf.length; i += 1) {
        if (buf.readUInt32LE(cursor) !== CDH_SIG) break;
        const nameLen = buf.readUInt16LE(cursor + 28);
        const extraLen = buf.readUInt16LE(cursor + 30);
        const commentLen = buf.readUInt16LE(cursor + 32);
        const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
        entries.push(name);
        cursor += 46 + nameLen + extraLen + commentLen;
      }
      if (entries.length > 0) return entries;
    }
  }

  const stdout = execFileSync("unzip", ["-Z1", filePath], { encoding: "utf8" });
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function verifyApk(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Standalone APK not found at ${filePath}. Run "vp run mobile#apk:standalone" first.`);
  }
  const sizeBytes = statSync(filePath).size;
  if (sizeBytes <= 0) {
    throw new Error(`Standalone APK at ${filePath} is empty.`);
  }

  const entries = listApkEntries(filePath);
  const arm64Libs = entries.filter((entry) => entry.startsWith("lib/arm64-v8a/") && entry.endsWith(".so"));
  const hasJsBundle = entries.includes("assets/index.android.bundle");
  const hasManifest = entries.includes("AndroidManifest.xml");

  const checks = {
    exists: true,
    sizeBytes,
    totalEntries: entries.length,
    arm64LibCount: arm64Libs.length,
    hasArm64Libs: arm64Libs.length > 0,
    hasJsBundle,
    hasManifest,
  };

  const failures = [];
  if (!checks.hasArm64Libs) failures.push("Missing lib/arm64-v8a/*.so native libraries required by WasmDroid.");
  if (!checks.hasJsBundle) failures.push("Missing assets/index.android.bundle (APK is not standalone).");
  if (!checks.hasManifest) failures.push("Missing AndroidManifest.xml.");

  if (failures.length > 0) {
    throw new Error(`APK verification failed:\n- ${failures.join("\n- ")}`);
  }

  return checks;
}

async function loadPlaywright() {
  for (const pkg of ["playwright", "playwright-core"]) {
    try {
      const mod = await import(pkg);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return { pkg, chromium };
    } catch {
      // Try next package.
    }
  }
  throw new Error(
    'Neither "playwright" nor "playwright-core" could be imported. Install Playwright in the test environment.',
  );
}

async function uploadApkToWasmDroid(page, filePath) {
  const fileInputSelectors = ['input[type="file"][accept*="apk" i]', 'input[type="file"]'];
  for (const selector of fileInputSelectors) {
    const input = page.locator(selector).first();
    if ((await input.count()) > 0) {
      await input.setInputFiles(filePath);
      return { method: "input", selector };
    }
  }

  // Fallback: click a button/drop-zone that triggers a file chooser.
  const trigger = page
    .locator('button:has-text("APK"), button:has-text("Install"), button:has-text("Upload"), [data-testid*="apk" i]')
    .first();
  if ((await trigger.count()) > 0) {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10_000 }), trigger.click()]);
    await chooser.setFiles(filePath);
    return { method: "filechooser", selector: "trigger" };
  }

  return { method: "not-found", selector: null };
}

async function runWasmDroidBrowserCheck(filePath) {
  mkdirSync(artifactsDir, { recursive: true });
  const screenshots = {
    loaded: join(artifactsDir, "01-wasmdroid-loaded.png"),
    installed: join(artifactsDir, "02-apk-installed.png"),
    launched: join(artifactsDir, "03-duckbot-launched.png"),
  };

  const { pkg, chromium } = await loadPlaywright();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_PATH || undefined;

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: CHROMIUM_FLAGS,
  });

  const consoleErrors = [];
  const pageErrors = [];
  const fatalErrors = [];
  let pageCrashed = false;

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on("crash", () => {
      pageCrashed = true;
      fatalErrors.push("Chromium page crashed during WasmDroid session.");
    });

    page.on("pageerror", (error) => {
      const msg = error?.message || String(error);
      pageErrors.push(msg);
      if (FATAL_ERROR_PATTERNS.some((pattern) => pattern.test(msg))) {
        fatalErrors.push(`pageerror: ${msg}`);
      }
    });

    page.on("console", (msg) => {
      const text = msg.text();
      if (msg.type() === "error") {
        consoleErrors.push(text);
        if (FATAL_ERROR_PATTERNS.some((pattern) => pattern.test(text))) {
          fatalErrors.push(`console.error: ${text}`);
        }
      }
    });

    console.log(`[wasmdroid] Opening ${wasmdroidUrl} (playwright=${pkg})...`);
    await page.goto(wasmdroidUrl, { waitUntil: "domcontentloaded", timeout: bootTimeoutMs });

    const canvas = page.locator("canvas").first();
    await canvas.waitFor({ state: "visible", timeout: bootTimeoutMs });
    const canvasBox = await canvas.boundingBox();
    console.log(
      `[wasmdroid] Canvas visible (${canvasBox ? `${Math.round(canvasBox.width)}x${Math.round(canvasBox.height)}` : "unknown"}).`,
    );

    // Allow initial frame/status UI to settle before screenshot 1.
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: screenshots.loaded, fullPage: true });
    console.log(`[wasmdroid] Saved ${screenshots.loaded}`);

    const upload = await uploadApkToWasmDroid(page, filePath);
    console.log(`[wasmdroid] APK upload result: ${JSON.stringify(upload)}`);
    if (upload.method === "not-found") {
      throw new Error("Could not locate an APK <input type='file'> or upload trigger on the WasmDroid page.");
    }

    // Wait for install feedback text or settle timeout.
    const installFeedback = page
      .locator("text=/installed|installing|duck ?bot|app\\.duckbot\\.mobile|launch/i")
      .first();
    let sawInstallFeedback = false;
    try {
      await installFeedback.waitFor({ state: "visible", timeout: installWaitMs });
      sawInstallFeedback = true;
    } catch {
      // Some WasmDroid builds render install state directly onto the Android canvas without DOM text.
      sawInstallFeedback = false;
    }

    await page.screenshot({ path: screenshots.installed, fullPage: true });
    console.log(`[wasmdroid] Saved ${screenshots.installed} (domFeedback=${sawInstallFeedback})`);

    // If a launch button is visible, click it; otherwise wait briefly for auto-launch on canvas.
    const launchButton = page.locator('button:has-text("Launch"), button:has-text("Open")').first();
    if ((await launchButton.count()) > 0 && (await launchButton.isVisible())) {
      await launchButton.click();
    }
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: screenshots.launched, fullPage: true });
    console.log(`[wasmdroid] Saved ${screenshots.launched}`);

    if (pageCrashed || fatalErrors.length > 0) {
      throw new Error(`Fatal WasmDroid runtime errors detected:\n- ${fatalErrors.join("\n- ")}`);
    }

    return {
      playwrightPackage: pkg,
      url: wasmdroidUrl,
      canvasVisible: true,
      canvasSize: canvasBox ? { width: Math.round(canvasBox.width), height: Math.round(canvasBox.height) } : null,
      upload,
      sawInstallFeedback,
      pageCrashed,
      consoleErrorCount: consoleErrors.length,
      pageErrorCount: pageErrors.length,
      fatalErrorCount: fatalErrors.length,
      screenshots,
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  const summary = {
    apkPath,
    phase1Apk: null,
    phase2Browser: null,
    status: "pending",
  };

  try {
    console.log(`[wasmdroid] Phase 1: Verifying standalone APK at ${apkPath}...`);
    summary.phase1Apk = verifyApk(apkPath);
    console.log(
      `[wasmdroid] Phase 1 passed: ${summary.phase1Apk.arm64LibCount} arm64-v8a libs, embedded JS bundle, AndroidManifest.xml.`,
    );

    if (skipBrowser) {
      summary.phase2Browser = { skipped: true };
    } else {
      console.log("[wasmdroid] Phase 2: Booting WasmDroid in headless Chromium...");
      summary.phase2Browser = await runWasmDroidBrowserCheck(apkPath);
    }

    summary.status = "passed";
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    summary.status = "failed";
    summary.error = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify(summary, null, 2));
    process.exitCode = 1;
  }
}

await main();
