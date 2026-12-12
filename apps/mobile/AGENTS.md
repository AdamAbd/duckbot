# apps/mobile — Agent Instructions

Expo SDK 58 + Expo Router, Android first (`app.duckbot.mobile`). Follow the root [AGENTS.md](../../AGENTS.md) first.

## Commands

- `vp run mobile#start` — Metro (dev client). Then `adb reverse tcp:8081 tcp:8081`. Do not set `CI=1`: Metro then stops watching files (no Fast Refresh, new files not found).
- `vp run mobile#android` — build, install and run on a connected device (`expo run:android`).
- `vp run mobile#apk` — debug APK at `android/app/build/outputs/apk/debug/app-debug.apk` (Gradle heap capped, no daemon).
- `vp run mobile#typecheck` — type-checks the app **and every `*.native.tsx`/`*.dom.tsx` in `packages/ui`**.
- `vp run mobile#tokens` — regenerate `src/tokens.gen.css` from `@duckbot/tokens` after a token change.
- Gallery of every native component: `duckbot:///dev/gallery?section=<id>`. Home (`/`) is the real app.
- Env (read at bundle time): `EXPO_PUBLIC_API_URL` (default production `https://duckbot-web.adam2802002.workers.dev`; local dev: `http://localhost:3000` + `adb reverse tcp:3000 tcp:3000`), `EXPO_PUBLIC_AUTH_PROVIDERS` (`google,github`), `EXPO_PUBLIC_FAKE_OAUTH=1` (GitHub button uses the server fake provider; local E2E stack only), `EXPO_PUBLIC_NO_AUTOFILL=1` (hint inputs to skip Android autofill on test devices).
- 8 GB Mac: one Gradle build at a time; stop Metro when you finish.

## Rules

- Screens come from `@duckbot/features` (`RegistryOutlet`, canonical paths from `docs/architecture/routes.md`). `src/app/index.tsx` and `src/app/[...path].tsx` mount them inside `ExpoNavigation` (`src/nav/expo-navigation.tsx`): a new path pushes a screen; a query change on the same path (`?settings=`, `?panel=`, `?thread=`) is `router.setParams`; Android Back closes an open overlay first. Do not add product screens here; put mobile variants (lanes L/M/N) next to the shared screen in `packages/features` and pick them with `PLATFORM`.
- Components come from `@duckbot/ui`; Metro picks `*.native.tsx`. Shared screens must not use DOM elements, `recharts`, `window`, or `document`.
- Metro (`metro.config.js`) forces one copy of React/RN/expo/uniwind/react-query, aliases `lucide-react` → `lucide-react-native`, and maps `sonner` → `packages/ui/src/lib/rn-sonner.ts`. Add new native singletons there.
- Styling is Uniwind (Tailwind 4) with tokens only. `src/global.css` `@source`s `packages/ui`; class names must be static strings.
- Platform APIs only through `src/platform/` (`createMobilePlatform`: SecureStore tokens, notifications, `openExternal`, `duckbot://` deep links).
- Data only through `@duckbot/data` with bearer auth. Google/GitHub sign-in: `signInWithProvider` (system browser → `duckbot://auth/callback?code` → `desktopExchange`). Do not import `better-auth` (dependency test).
- Push (`src/platform/push.ts`, `push-bridge.tsx`): channel `needs_you`, category `approval` (Approve / Deny without opening the app → `resolveApproval`; the server decides, `409` = already answered), tap → same-app path only. The device registers after sign-in only when notification permission is already granted (the app never prompts on its own) **and** FCM is configured. FCM needs `google-services.json` from the owner's Firebase project at `apps/mobile/google-services.json`, `"android": { "googleServicesFile": "./google-services.json" }` in `app.json`, and a rebuilt APK. Without it push is off and the app runs normally.
- Generative UI: Bot text with a ```` ```openui ```` block renders with `GenUi` (`@duckbot/ui`, OpenUI react-lang). Approvals and Profile Proposals render only from the server ApprovalStore, never from OpenUI.
- Composer uses Tiptap in Expo DOM (`composer-editor.dom.tsx`); after 8 s without `onReady` it falls back to a native `TextInput`.
- Never import `@duckbot/harness`, `@duckbot/db`, or `cloudflare:*`. A test enforces this.
- Native render tests: `packages/ui/src/**/*.native.test.tsx` with `src/test/rn-mock.native.tsx` + `native-mocks.ts` (run by `vp test`).
