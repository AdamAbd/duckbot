// Wave 4-S (M3): Computers, Desktop pairing and Coding Agent Run screens. Platform-neutral:
// `@duckbot/ui` only, data through `@duckbot/data`; the Desktop app adds `platform.bridge`.
export { ComputersSettings, type ComputersSettingsProps } from "./computers-settings";
export { pauseResultMessage, showPauseResult, type PauseResult } from "./pause-all";
export { PairDesktop, type PairDesktopProps } from "./pair-desktop";
export { DesktopFolders } from "./desktop-folders";
export {
  CodingRunCard,
  codingPlace,
  codingSteps,
  codingTraceState,
  lastDiff,
  outputTail,
  RUN_STOPPED_COPY,
  type CodingRunCardProps,
} from "./coding-run-card";
export { agentComputers, agentsOnComputers, type AgentComputer, type AgentOnComputer } from "./agent-computers";
export { BotComputer, type BotComputerProps } from "./bot-computer";
export { MissedRunCard, type MissedRunCardProps } from "./missed-run-card";
export { AGENT_LOGOS, AGENT_NAMES, displayPath, formatElapsed, useBridge, useBridgeSessions } from "./bridge";
