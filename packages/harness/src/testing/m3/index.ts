/** M3 test fakes: fake Desktop daemon, fake Instabox API, fake Coding Agent CLIs. */
export {
  createFakeInstabox,
  FAKE_CLI_DIR,
  type FakeInstabox,
  type FakeInstaboxState,
  type FakeMachine,
} from "./fake-instabox";
export { FakeDaemon, makeGitRepo, type FakeDaemonOptions, type FakeTransport } from "./fake-daemon";
