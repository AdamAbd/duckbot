---
name: figma-console
description: Connects to Southleft Figma Console MCP Cloud Mode to pair with Figma Desktop Bridge, read or capture designs, and sync the Duck Bot Figma file.
---

# Figma Console MCP (Cloud Mode)

Use this skill to talk to the Southleft Figma Console MCP endpoint (`https://figma-console-mcp.southleft.com/mcp`) from the remote environment.

## Prerequisites

- The environment must provide `FIGMA_ACCESS_TOKEN` (a Figma Personal Access Token starting with `figd_`, scoped to `figma-console-mcp.southleft.com`).
- Never print, log, or write `FIGMA_ACCESS_TOKEN` to disk.
- The User must run the **Figma Desktop Bridge** plugin in Figma Desktop to enable Cloud Mode write and live-capture tools.

## Helper Script

Run the bundled client from the repository root:

```bash
node .agents/skills/figma-console/scripts/figma-mcp.mjs <command> [args]
```

Commands:

- `init` — Start a new MCP session.
- `list [filter]` — List available MCP tools, optionally filtered by substring.
- `call <toolName> ['{json}']` — Call an MCP tool and print the JSON-RPC response.
- `screenshot [outputPath] ['{json}']` — Capture a PNG screenshot with `figma_capture_screenshot` and save it to `outputPath`.

## Pairing Workflow

1. Generate a 6-character pairing code:

   ```bash
   node .agents/skills/figma-console/scripts/figma-mcp.mjs call figma_pair_plugin '{}'
   ```

2. Give the 6-character code to the User. The code expires after 5 minutes.
3. Ask the User to enter the code in **Figma Desktop Bridge** and select **Connect**.
4. Verify the connection:

   ```bash
   node .agents/skills/figma-console/scripts/figma-mcp.mjs call figma_diagnose '{}'
   ```

## Common Read-Only Checks

- Check connection status: `call figma_diagnose '{}'`
- Read text styles: `call figma_get_text_styles '{}'`
- Read variables: `call figma_get_variables '{}'`
- Capture the active page: `screenshot /tmp/figma-page.png '{}'`
