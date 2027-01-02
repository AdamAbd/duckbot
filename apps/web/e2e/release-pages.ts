import { COS, hasText } from "./screens/studio";

const chat = `/chat/${COS}`;
const settings = (name: string) => `${chat}?settings=${name}`;

/** One entry point per available feature group. Use Studio with seeded Bots and a pending Research Bot Approval. */
export const RELEASE_PAGES = [
  { id: "01-sign-in", path: "/sign-in", ready: hasText("Sign in to Duck Bot") },
  { id: "02-chat", path: chat, ready: `!!document.querySelector('[data-slot="composer"] [contenteditable]')` },
  { id: "03-approval", path: "/chat/research-bot", ready: hasText("Approve") },
  { id: "04-desk", path: "/desk", ready: `!!document.querySelector('button[aria-label="Filter Desk"]')` },
  { id: "05-agenda", path: "/routines", ready: hasText("No routines yet") },
  { id: "06-computers", path: settings("computers"), ready: hasText("Use command line") },
  { id: "07-new-group", path: `${chat}?new=group`, ready: hasText("New Group") },
  { id: "08-tasks", path: "/tasks", ready: hasText("No tasks yet") },
  { id: "09-general", path: settings("general"), ready: hasText("Time zone") },
  { id: "10-models", path: settings("models"), ready: hasText("Main model") },
  { id: "11-apps", path: settings("apps"), ready: hasText("Start here") },
  { id: "11-add-mcp", path: settings("apps&add=mcp"), ready: hasText("Server URL") },
  { id: "12-profile", path: `${chat}?panel=profile`, ready: hasText("Works with") },
  { id: "13-notifications", path: settings("notifications"), ready: hasText("Approvals, Secret requests") },
  { id: "14-not-found", path: "/no-such-page", ready: hasText("404") },
  { id: "17-email", path: settings("email"), ready: hasText("Who can email your Bots") },
  { id: "18-usage", path: settings("usage"), ready: hasText("Limits") },
  { id: "19-add-skill", path: settings("skills&add=skill"), ready: hasText("From a GitHub link") },
  { id: "21-voice", path: settings("models&show=advanced"), ready: hasText("Transcription model") },
] as const;
