import { readFileSync } from "node:fs";
import { verifyAuditExport } from "./audit";
import { connectLocalMcp } from "./connect";

function usage(): never {
  console.error(`Usage:
  tenurely verify-audit <file.json>
  tenurely init [--base-url URL] [--agent-slug SLUG]
  tenurely connect --org SLUG --token TOKEN [--base-url URL] [--agent-slug SLUG]`);
  process.exit(1);
}

async function main() {
  const [, , command, ...args] = process.argv;
  if (!command) usage();

  if (command === "verify-audit") {
    const file = args[0];
    if (!file) usage();
    const raw = readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    const result = verifyAuditExport(parsed);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.valid ? 0 : 2);
  }

  if (command === "connect") {
    const org = flag(args, "--org");
    const token = flag(args, "--token");
    if (!org || !token) usage();
    const result = connectLocalMcp({
      org,
      token,
      baseUrl: flag(args, "--base-url"),
      agentSlug: flag(args, "--agent-slug"),
    });
    console.log(
      JSON.stringify(
        {
          org,
          gatewayUrl: result.gatewayUrl,
          discovered: result.discovered,
          wrapped: result.wrapped,
          backups: result.backups,
          behavior:
            "Discovered local MCP configs were wrapped through the Tenurely Streamable HTTP proxy. Original files were copied to *.tenurely.bak.",
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "init") {
    const baseUrl = flag(args, "--base-url") ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const slug = flag(args, "--agent-slug") ?? "your-agent";
    const proxyUrl = `${baseUrl.replace(/\/$/, "")}/api/gateway/mcp/${slug}`;
    const snippets = {
      proxyUrl,
      cursor: {
        mcpServers: {
          tenurely: { url: proxyUrl, headers: { Authorization: "Bearer ${TENURELY_AGENT_TOKEN}" } },
        },
      },
      claudeDesktop: {
        mcpServers: {
          tenurely: {
            command: "npx",
            args: ["-y", "mcp-remote", proxyUrl, "--header", "Authorization: Bearer ${TENURELY_AGENT_TOKEN}"],
          },
        },
      },
      windsurf: {
        mcpServers: {
          tenurely: { serverUrl: proxyUrl, headers: { Authorization: "Bearer ${TENURELY_AGENT_TOKEN}" } },
        },
      },
    };
    console.log(JSON.stringify(snippets, null, 2));
    return;
  }

  usage();
}

function flag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx >= 0) return args[idx + 1];
  return undefined;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
