// Metro for the Bun monorepo. Expo SDK 52+ configures watchFolders and nodeModulesPaths itself.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

const config = getDefaultConfig(__dirname);

// One copy of each runtime singleton. Workspace packages pin other React versions for web
// (react 19.3.1); React Native needs the exact renderer version (19.3.0) and one module instance.
const SINGLETONS = new Set([
  "react",
  "react-dom",
  "react-native",
  "react-native-svg",
  "react-native-safe-area-context",
  "react-native-screens",
  "react-native-webrtc",
  "react-native-webview",
  "expo",
  "expo-router",
  "expo-audio",
  "uniwind",
  "@rn-primitives/portal",
  "@tanstack/react-query",
  "lucide-react-native",
]);
// Shared screens may import web icons; native renders the same icon set.
const ALIASES = { "lucide-react": "lucide-react-native" };
const APP = path.join(__dirname, "package.json");
const UI = path.resolve(__dirname, "../../packages/ui");
// DOM-only modules that shared code may import: native files with the same API.
const NATIVE_FILES = { sonner: path.join(UI, "src/lib/rn-sonner.ts") };

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== "web" && NATIVE_FILES[moduleName]) return { type: "sourceFile", filePath: NATIVE_FILES[moduleName] };
  if (ALIASES[moduleName] && platform !== "web") moduleName = ALIASES[moduleName];
  const parts = moduleName.split("/");
  const pkg = moduleName.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  const ctx = SINGLETONS.has(pkg) ? { ...context, originModulePath: APP } : context;
  return (upstream ?? context.resolveRequest)(ctx, moduleName, platform);
};

module.exports = withUniwindConfig(config, {
  cssEntryFile: "./src/global.css",
  dtsFile: "./src/uniwind-types.d.ts",
});
