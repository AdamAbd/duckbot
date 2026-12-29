# ADR 0015: Connect Apps through Direct MCP First, Composio Second

- **Status:** Accepted
- **Date:** 2026-12-23

Duck Bot connects an App through the official MCP server of its vendor when that server is suitable. Composio stays for other Apps and for App Triggers.

Google is an exception for now. On 2026-12-23, the owner deferred direct MCP for Google. Google Apps continue to use Composio.

A server is suitable when it passes these checks:

1. The App vendor operates it over HTTPS.
2. The User can sign in with OAuth, or connect with a BYOK Key of the vendor.
3. It lists each tool separately, so the User can confirm each Action Class.

An App of the catalog uses a sign-in or a key of the User. It never uses a limit that Users share. The owner decided this on 2026-12-29 ([#283](https://github.com/AdamAbd/duckbot/issues/283)).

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

### Notion and Linear (checked on 2026-12-29)

The addresses come from the vendor documentation. The sign-in facts come from the public metadata at `/.well-known/`. We did not sign in.

| Fact | Notion | Linear |
|---|---|---|
| Address | `https://mcp.notion.com/mcp` | `https://mcp.linear.app/mcp` |
| Source | [Notion documentation](https://developers.notion.com/guides/mcp/get-started-with-mcp) | [Linear documentation](https://linear.app/docs/mcp) |
| Hosted client document | Yes | Yes |
| Automatic registration | Yes | Yes |
| PKCE `S256` and `iss` | Yes | Yes |
| Tool list in the documentation | Yes | No |

### Server tests (29 December 2026)

This is the record of [#229](https://github.com/AdamAbd/duckbot/issues/229). Only a server with the result `passed` can enter the catalog. Notion and Linear are in the catalog from #224. Their live sign-in is an open owner step.

**Servers without a sign-in.** One live check ran for each server from a computer, not from the Duck Bot Worker. It used the client code of Duck Bot, no key, and no account. It read the tool list and called one read tool with public data. The listed tools only read, so there is no write to test. `Disconnect` deletes the local copy only, because there is no token to revoke. The tests with fake servers cover this step.

| Server | Address | Source | Tools | Read | Result |
|---|---|---|---|---|---|
| Context7 | `https://mcp.context7.com/mcp` | [Documentation](https://context7.com/docs/resources/all-clients), [terms](https://upstash.com/trust/terms.pdf) | 2 | `resolve-library-id` | `passed` |
| DeepWiki | `https://mcp.deepwiki.com/mcp` | [Documentation](https://docs.devin.ai/work-with-devin/deepwiki-mcp), [terms](https://cognition.com/legal/platform-terms-of-service) | 3, without annotations | `read_wiki_structure` | `passed` |
| Exa | `https://mcp.exa.ai/mcp` | [Documentation](https://exa.ai/docs/get-started/exa-mcp), [terms](https://exa.ai/assets/Exa_Labs_Terms_of_Service.pdf) | 2 | `web_fetch_exa` | `passed` |
| Hugging Face | `https://huggingface.co/mcp` | [Documentation](https://huggingface.co/docs/hub/agents-mcp), [server source](https://github.com/huggingface/hf-mcp-server), [terms](https://huggingface.co/terms-of-service) | 3 | `hub_repo_details` | `passed` |
| Firecrawl | `https://mcp.firecrawl.dev/v2/mcp` | [Documentation](https://docs.firecrawl.dev/mcp-server/keyless), [terms](https://www.firecrawl.dev/terms-of-service) | 3 | `firecrawl_scrape` | `failed`: the server listed its tools, but refused the read and asked for an API key. It stays on Composio |

DeepWiki passed the check, but it is not in the catalog since [#283](https://github.com/AdamAbd/duckbot/issues/283). It has no key and no sign-in, so its Users would share one limit. A User can add it as a custom MCP server. A connection from #229 becomes a custom MCP server.

The documentation of Context7, DeepWiki, Exa, and Firecrawl permits use without a key. The source of the Hugging Face server says that a request without a token gets read-only tools. The terms of Exa have a general rule against automatic collection of data. Its documentation offers this server to all MCP clients without a key.

**Limit without a key:** Each of these vendors can limit requests without a key, for example by IP address. The requests come from the Duck Bot server, so its Users would share one limit. Thus each User connects with their own key. When a vendor reports a limit, the rules of [#205](https://github.com/AdamAbd/duckbot/issues/205) apply to this User only.

**Key of the User (checked on 29 December 2026).** These facts come from the documentation and the public source of each vendor. No test with a real key ran. The owner does this test.

| App | Header | Page for the key | Answer to a wrong key |
|---|---|---|---|
| Exa | `x-api-key` | [Exa](https://dashboard.exa.ai/api-keys) | The server lists its tools. A tool call gives an error with the status 401 ([source](https://github.com/exa-labs/exa-mcp-server)) |
| Context7 | `Authorization: Bearer` | [Context7](https://context7.com/dashboard) | The server lists its tools. A tool call gives the error `Invalid API key` ([source](https://github.com/upstash/context7)) |
| Hugging Face | `Authorization: Bearer` | [Hugging Face](https://huggingface.co/settings/tokens) | HTTP 401 for each request ([source](https://github.com/huggingface/hf-mcp-server)) |

- **Test of a key:** For Exa and Context7, Duck Bot also makes one small read before it saves the key. This read uses a small part of the quota of the User.
- **Known limit:** When Hugging Face cannot check a token, its server accepts the request. A wrong token can then connect. The next refusal shows `Needs a key`.
- **More tools:** A key can give tools that write or cost money. The User reviews each tool first.

**Servers with a sign-in.** We read only the vendor documentation and the public metadata at `/.well-known/`. No sign-in, read, write, or `Disconnect` ran. All these servers list PKCE `S256` and automatic registration.

| Server | Address | Source | Hosted client document | `iss` | Revocation | Result |
|---|---|---|---|---|---|---|
| ClickUp | `https://mcp.clickup.com/mcp` | [Documentation](https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server) | Yes | Yes | No | `not tested: needs an account of the owner` |
| Todoist | `https://ai.todoist.net/mcp` | [Documentation](https://developer.todoist.com/api/v1/) | Yes | No | Yes | `not tested: needs an account of the owner` |
| Airtable | `https://mcp.airtable.com/mcp` | [Documentation](https://support.airtable.com/articles/9897799762-using-the-airtable-mcp-server) | Yes | No | No | `not tested: needs an account of the owner` |
| Canva | `https://mcp.canva.com/mcp` | Metadata only. The [help page](https://www.canva.com/help/mcp-agent-setup/) refused an automatic read, so compare the address first | Yes | No | Yes | `not tested: needs an account of the owner` |
| Sentry | `https://mcp.sentry.dev/mcp` | [Documentation](https://mcp.sentry.dev/) | Yes | Yes | Yes | `not tested: needs an account of the owner` |
| Vercel | `https://mcp.vercel.com` | [Documentation](https://vercel.com/docs/agent-resources/vercel-mcp). It accepts clients with a hosted client document | Yes | Yes | Yes | `not tested: needs an account of the owner` |
| Cloudflare | `https://mcp.cloudflare.com/mcp` | [Documentation](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/) | Yes | Yes | Yes | `not tested: needs an account of the owner` |
| Atlassian | `https://mcp.atlassian.com/v2/mcp` | [Documentation](https://support.atlassian.com/atlassian-ai-gateway/docs/get-started-with-the-atlassian-remote-mcp-server/) | Yes | No | Yes | `not tested: needs an account of the owner` |
| Figma | `https://mcp.figma.com/mcp` | [Documentation](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/) | No | Yes | Yes | `not tested: needs an account of the owner`. The documentation permits only clients from the Figma MCP catalog. Duck Bot must apply first |
| Stripe | `https://mcp.stripe.com` | [Documentation](https://docs.stripe.com/mcp) | No | No | Yes | `not tested: needs an account of the owner` |
| Supabase | `https://mcp.supabase.com/mcp` | [Documentation](https://supabase.com/docs/guides/ai-tools/mcp) | No | Yes | No | `not tested: needs an account of the owner` |

**Servers that need a client ID from the User.** GitHub, Slack, Asana, HubSpot, and Box list no automatic registration. They are not in the catalog and are `not tested: needs an account of the owner`. `mcpClientPage()` in `app-mcp.ts` has the vendor page for each one.

### Steps to test a server

The owner needs a test account at the vendor. No code change is necessary.

1. Open Settings `Apps` and select `+`. Enter the name and the address from the table. Select `Connect`.
2. For an App with a BYOK Key, open its page in the catalog instead, and select `Connect`. Create the key on the vendor page. Enter a wrong key first: the page must refuse it. Then enter the correct key, and go to step 4.
3. If the page asks for a client ID, open the vendor page. Create an OAuth app with the callback address from Duck Bot. Enter the client ID and the secret.
4. Sign in at the vendor, if it has a sign-in. Examine the tools and confirm one read tool and one write tool.
5. In a chat, ask the Bot for one read. Then ask for one write, and approve it. Use test data only.
6. Select `Disconnect`. Make sure that the vendor no longer lists the connection, if it has such a list.
7. Record the date and the result in the table. After `passed`, add one entry to `MCP_APPS` in `app-mcp.ts` and its name to `app-catalog.test.ts`.

## Current State

- Notion and Linear connect through the MCP servers of their vendors ([#224](https://github.com/AdamAbd/duckbot/issues/224)). Exa, Context7, and Hugging Face connect with a key of the User ([#283](https://github.com/AdamAbd/duckbot/issues/283)). They need no Composio Key. All other Apps of the catalog use Composio.
- `packages/domain/src/app-mcp.ts` contains these servers. Each entry has its address, source, and check date. A new server needs only a new entry and its name in the test. A test refuses a Google App.
- The User can enter a client ID and an optional client secret when a vendor has no automatic registration.
- A custom MCP server accepts no sign-in, OAuth sign-in, or one static Vault Secret.
- Duck Bot stores one App Account for each account: at most five for each App ([#230](https://github.com/AdamAbd/duckbot/issues/230)). Each one connects through Composio or through MCP ([#238](https://github.com/AdamAbd/duckbot/issues/238)).

[M34 and M35](../roadmap/phase-3-apps.md) contain the work.

## Consequences

- Show one catalog in Settings `Apps`. The User selects an App, not a protocol.
- Encrypt MCP OAuth tokens with the built-in Vault encryption. This adds to [ADR 0008](./0008-vault-secrets-never-in-context.md). Composio still holds the tokens of its own connections.
- Never store these tokens in plain Durable Object storage. The default OAuth provider of the Agents SDK does this, so Duck Bot needs its own provider.
- Make no request to an App that needs a key without the key of that User. The key is in Vault and goes only to the host of the server.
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
