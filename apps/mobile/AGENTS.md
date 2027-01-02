# apps/mobile — Agent Instructions

Expo SDK 58 + Expo Router, Android first (`app.duckbot.mobile`). Follow the root [AGENTS.md](../../AGENTS.md) first.

## Commands

- `vp run mobile#start` — Metro (dev client). Then `adb reverse tcp:8081 tcp:8081`. Do not set `CI=1`: Metro then stops watching files (no Fast Refresh, new files not found).
- `vp run mobile#android` — build, install and run on a connected device (`expo run:android`).
- `vp run mobile#apk` — debug APK at `android/app/build/outputs/apk/debug/app-debug.apk` (Gradle heap capped, no daemon).
- `vp run mobile#typecheck` — type-checks the app **and every `*.native.tsx`/`*.dom.tsx` in `packages/ui`**.
- `vp run mobile#tokens` — regenerate `src/tokens.gen.css` from `@duckbot/tokens` after a token change.
- Gallery of every native component: `duckbot:///dev/gallery?section=<id>`. Home (`/`) is the real app.
- Env (read at bundle time): `EXPO_PUBLIC_API_URL` (default production `https://duckbot.adamabd.id`; local dev: `http://localhost:3000` + `adb reverse tcp:3000 tcp:3000`), `EXPO_PUBLIC_FAKE_OAUTH=1` (GitHub button uses the server fake provider; local E2E stack only), `EXPO_PUBLIC_NO_AUTOFILL=1` (hint inputs to skip Android autofill on test devices).
- 8 GB Mac: one Gradle build at a time; stop Metro when you finish.

## Rules

- Screens come from `@duckbot/features` (`RegistryOutlet`, canonical paths from `docs/architecture/routes.md`). `src/app/index.tsx` and `src/app/[...path].tsx` mount them inside `ExpoNavigation` (`src/nav/expo-navigation.tsx`): a new path pushes a screen; a query change on the same path (`?settings=`, `?panel=`, `?thread=`) is `router.setParams`; Android Back closes an open overlay first. Do not add product screens here; put mobile variants (lanes L/M/N) next to the shared screen in `packages/features` and pick them with `PLATFORM`.
- Components come from `@duckbot/ui`; Metro picks `*.native.tsx`. Shared screens must not use DOM elements, `recharts`, `window`, or `document`.
- Metro (`metro.config.js`) forces one copy of React/RN/expo/uniwind/react-query, aliases `lucide-react` → `lucide-react-native`, and maps `sonner` → `packages/ui/src/lib/rn-sonner.ts`. Add new native singletons there.
- Styling is Uniwind (Tailwind 4) with tokens only. `src/global.css` `@source`s `packages/ui`; class names must be static strings.
- Platform APIs only through `src/platform/` (`createMobilePlatform`: SecureStore tokens, notifications, `openExternal`, `duckbot://` deep links).
- Data only through `@duckbot/data` with bearer auth. Google/GitHub sign-in: `signInWithProvider` (system browser → `duckbot://auth/callback?code` → `desktopExchange`). Sign-in to an MCP server returns to `duckbot://mcp/callback`. Do not import `better-auth` (dependency test).
- Android Welcome checks the server before sign-in. SecureStore keeps the confirmed origin and a new storage prefix for each switch.
- The selected server supplies the sign-in methods. Only the default server can use Android push until M25.
- Push uses the `needs_you` channel and the `approval` category. See `src/platform/push.ts` and `push-bridge.tsx`.
  - The User can select Approve or Deny in the notification. A command, a Skill script, a Report, and each other type in `mustOpenApproval` have no buttons.
  - The server checks the Approval. A second answer returns HTTP 409.
  - A tap can open only a route in this app.
  - The phone registers after sign-in if the User permits notifications.
  - Put the Firebase Android configuration in `apps/mobile/google-services.json`. Rebuild the APK.
  - For local tests, set `FCM_DEV_PROJECT_ID` and `FCM_DEV_ACCESS_TOKEN` in `apps/web/.dev.vars`.
  - Use a short-lived access token for the same project. Remove it after the test.
  - The production Worker uses Workload Identity Federation. Follow the [Worker instructions](../web/AGENTS.md#android-push).
- Generative UI: Bot text with a ```` ```openui ```` block renders with `GenUi` (`@duckbot/ui`, OpenUI react-lang). Approvals and Profile Proposals render only from the server ApprovalStore, never from OpenUI.
- Composer uses Tiptap in Expo DOM (`composer-editor.dom.tsx`); after 8 s without `onReady` it falls back to a native `TextInput`.
- Never import `@duckbot/harness`, `@duckbot/db`, or `cloudflare:*`. A test enforces this.
- Native render tests: `packages/ui/src/**/*.native.test.tsx` with `src/test/rn-mock.native.tsx` + `native-mocks.ts` (run by `vp test`).
