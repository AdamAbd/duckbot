# ADR 0004: Shared UI with One Prop Contract and `.web` / `.native` Files

- **Status:** Accepted
- **Date:** 2026-12-06

Every component in `packages/ui` exposes one shared prop contract. Developers implement each component as `name.web.tsx` (shadcn and Tailwind CSS v4) and `name.native.tsx` (React Native Reusables and Uniwind). The platform bundler selects the correct file at build time.

Screens live once in `packages/features`. Data access goes through `packages/data` (TanStack Query over HTTP and WebSocket, never TanStack Start server functions). Pure business rules live in `packages/domain`. Design tokens live only in `packages/tokens`.

Duck Bot rejects a single-DOM-component approach because shadcn does not run on React Native. The only exception is the Composer on mobile, which loads the Tiptap web editor inside an Expo DOM component with a native fallback.
