# ADR 0015: Connect Apps through Direct MCP First, Composio Second

- **Status:** Accepted
- **Date:** 2026-12-23

Duck Bot connects an App through the official MCP server of its vendor when that server is suitable. Composio stays for other Apps and for App Triggers.

Google is an exception for now. On 2026-12-23, the owner deferred direct MCP for Google. Google Apps continue to use Composio.

A server is suitable when it passes these checks:

1. The App vendor operates it over HTTPS.
2. The User can sign in with OAuth, or the server needs no sign-in.
3. It lists each tool separately, so the User can confirm each Action Class.

Use this order for each App:

1. The official MCP server of the vendor.
2. Composio, with the BYOK Key of the User.
3. A third-party gateway, only when the User adds it as a custom MCP server.

| Option | Decision | Reason |
|---|---|---|
| **Direct MCP first, Composio second** | Adopt | Direct calls do not use the Composio quota. Composio still covers Triggers and other Apps |
| **Composio only** | Reject | One vendor and one quota control all Apps |
| **Direct MCP only** | Reject | It has no replacement for Composio Triggers. Some vendors need an OAuth client from the User |
| **Replace Composio with another broker** | Reject | Each broker below has a smaller free plan or less control for each tool |

## Evidence (checked on 2026-12-23)

- **Composio quota:** Hobby includes 100,000 tool calls each month. Apps with the Composio OAuth client get only 20,000 of these calls.
- **Server probe:** We read the public sign-in metadata of 40 servers. We did not complete a real sign-in.

| Sign-in type | Servers in the probe |
|---|---|
| No sign-in for the basic tools | Context7, DeepWiki, Exa, Firecrawl, Hugging Face |
| Automatic client registration | Notion, Linear, ClickUp, Todoist, Airtable, Canva, Sentry, Vercel, Cloudflare, Atlassian, Figma, Stripe, Supabase, and others |
| OAuth client from the User | Gmail, Google Calendar, Google Drive, GitHub, Slack, Asana, HubSpot, Box |

- **Google:** The [official MCP servers](https://developers.google.com/workspace/guides/configure-mcp-servers) cover Gmail, Calendar, Drive, Docs, Sheets, and Slides. The Duck Bot client read the tool lists of the first five without sign-in.
- **Google quota:** The [free limit](https://developers.google.com/workspace/guides/quota-pricing) is 5,000 requests each day for each project and product. All Users of one OAuth client share it.
- **Google approval forms:** The main Google endpoint needs [form elicitation](https://developers.google.com/workspace/guides/mcp-elicitation). Duck Bot does not support it yet.

| Other broker | Free plan | Main limit for Duck Bot |
|---|---|---|
| [MCPku](https://mcpku.com/docs) | 300 calls, 3 connections | It exposes three general tools. The User cannot confirm an Action Class for each App tool |
| Nango | 10,000 calls, 10 connections | The free self-hosted version has sign-in and proxy functions only |
| Arcade | 2,000 calls | More calls need a paid plan |
| Zapier | 100 tasks | MCP calls use the task quota from 5 January 2027 |
| Pipedream | Development only | Production needs a paid plan |

MCPku can help a User who needs Midtrans, Xendit, or Moota. The User can add it as a custom MCP server after M34.

## Current State

The code does not follow this order yet.

- The catalog in Settings `Apps` uses Composio only.
- A custom MCP server accepts no sign-in, OAuth sign-in, or one static Vault Secret. Duck Bot does not refresh or revoke OAuth tokens yet.
- Duck Bot stores one connection for each App.

[M34 and M35](../roadmap/phase-3-apps.md) contain the work.

## Consequences

- Show one catalog in Settings `Apps`. The User selects an App, not a protocol.
- Encrypt MCP OAuth tokens with the built-in Vault encryption. This adds to [ADR 0008](./0008-vault-secrets-never-in-context.md). Composio still holds the tokens of its own connections.
- Never store these tokens in plain Durable Object storage. The default OAuth provider of the Agents SDK does this, so Duck Bot needs its own provider.
- The User owns the OAuth client when a vendor needs one. This follows [ADR 0007](./0007-byok-everything.md).
- Keep the Action Class review and the Policy Gate for each MCP tool. A tool annotation from a server is only a hint.
- Resolve Approvals through `ApprovalStore` only. An approval form from a server must not replace it.
- Keep Composio for App Triggers. A direct MCP connection does not wake a Bot.
- Do not move an existing Composio connection without a User action.

## When to Review

Review this decision when one of these events occurs:

- MCP servers of the main Apps can send events that replace Composio Triggers.
- Google removes the free quota or the personal setup.
- Composio removes the Hobby plan.
