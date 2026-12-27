/** The fixed sample data. No value belongs to a real User or a real service. */
export const SAMPLE = {
  user: "Alex Doe",
  email: "alex@example.test",
  timezone: "Asia/Jakarta",
  bots: ["Chief of Staff", "Research Bot", "Code Bot"],
  model: "duckbot-echo (Echo Model)",
  services: "Local fakes of the Model API, Composio, Infisical, GitHub, MCP, Instabox, email, and a Desktop",
  clock:
    "Clock times show 09:41, but Routine times and quiet hours stay. Durations show 3s. Dates are the real dates of the run.",
} as const;
