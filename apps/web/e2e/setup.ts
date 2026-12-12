import { afterAll } from "vite-plus/test";
import { stopAllProcessGroups } from "./servers";

// After each E2E file: stop every server process group it started, even when its `beforeAll`
// timed out before `startServers` returned (D15: a leaked `emulate` outlived the run).
afterAll(() => stopAllProcessGroups());
