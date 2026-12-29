import type { AppCategory } from "@duckbot/domain";

/** Three first prompts for the page of one App. Each prompt starts a chat. */
type Prompts = readonly [string, string, string];

const BY_APP: Record<string, Prompts> = {
  gmail: [
    "What needs a reply today in Gmail?",
    "Draft an answer to my last Gmail email. Do not send it.",
    "Sum up my unread Gmail threads.",
  ],
  googlecalendar: [
    "What is on my Google Calendar today?",
    "Find a free hour this week in my Google Calendar.",
    "Which of my meetings overlap this week?",
  ],
  googledrive: [
    "Find the files that I changed this week in Google Drive.",
    "Sum up my newest document in Google Drive.",
    "Which Google Drive files did I share with other people?",
  ],
  notion: [
    "Which tasks are late in Notion?",
    "Find my newest pages in Notion.",
    "Sum up the Notion page that I changed last.",
  ],
  slack: [
    "What did I miss in Slack today?",
    "Find Slack messages that wait for my answer.",
    "Sum up my busiest Slack channel this week.",
  ],
  github: [
    "Which GitHub pull requests wait for my review?",
    "Sum up my open GitHub issues.",
    "What changed in my GitHub repositories this week?",
  ],
  exa: [
    "Search the web with Exa for news about electric bikes.",
    "Read react.dev with Exa and sum it up.",
    "Find three good articles about sleep with Exa.",
  ],
  context7: [
    "How do I use useEffect in React? Check Context7.",
    "Find the current Tailwind CSS setup steps in Context7.",
    "Show a Zod example from Context7.",
  ],
  deepwiki: [
    "What does the repository facebook/react do? Ask DeepWiki.",
    "How is the code of vitejs/vite organized? Ask DeepWiki.",
    "Which wiki pages does DeepWiki have for honojs/hono?",
  ],
  huggingface: [
    "Which models are popular on Hugging Face today?",
    "Find a small speech-to-text model on Hugging Face.",
    "Sum up a new paper from Hugging Face.",
  ],
};

const BY_CATEGORY: Partial<Record<AppCategory, (app: string) => Prompts>> = {
  email: (app) => [
    `What needs a reply today in ${app}?`,
    `Sum up what is new in ${app}.`,
    `What can you do in ${app}?`,
  ],
  calendar: (app) => [`What is next in ${app}?`, `Sum up my week in ${app}.`, `What can you do in ${app}?`],
  messages: (app) => [
    `What did I miss in ${app} today?`,
    `Sum up what is new in ${app}.`,
    `What can you do in ${app}?`,
  ],
  files: (app) => [`Find my newest files in ${app}.`, `Sum up what changed in ${app}.`, `What can you do in ${app}?`],
  tasks: (app) => [`Which tasks are late in ${app}?`, `Sum up my open work in ${app}.`, `What can you do in ${app}?`],
};

export function appPrompts(app: { toolkit: string; name: string; category: AppCategory | null }): Prompts {
  const own = Object.hasOwn(BY_APP, app.toolkit) ? BY_APP[app.toolkit] : undefined;
  const byCategory = app.category ? BY_CATEGORY[app.category]?.(app.name) : undefined;
  return (
    own ??
    byCategory ?? [`What is new in ${app.name}?`, `Sum up my work in ${app.name}.`, `What can you do in ${app.name}?`]
  );
}
