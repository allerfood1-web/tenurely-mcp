import { readFileSync } from "node:fs";
import { verifyAuditExport } from "./audit";
import { connectLocalMcp } from "./connect";

export type CliIo = {
  stdout: (message: string) => void;
  stderr: (message: string) => void;
};

const defaultIo: CliIo = {
  stdout: (message) => console.log(message),
  stderr: (message) => console.error(message),
};

function usage(io: CliIo): number {
  io.stderr(`Usage:
  tenurely verify-audit <file.json>
  tenurely init [--base-url URL] [--agent-slug SLUG]
  tenurely connect --org SLUG --token TOKEN [--base-url URL] [--agent-slug SLUG]`);
  return 1;
}

function flag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx >= 0) return args[idx + 1];
  return undefined;
}

export function verifyAuditFile(file: string): ReturnType<typeof verifyAuditExport> {
  const raw = readFileSync(file, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return verifyAuditExport(parsed);
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const [command, ...args] = argv;
  if (!command) return usage(io);

  if (command === "verify-audit") {
    const file = args[0];
    if (!file) return usage(io);
    const result = verifyAuditFile(file);
    io.stdout(JSON.stringify(result, null, 2));
    return result.valid ? 0 : 2;
  }

  if (command === "connect") {
    const org = flag(args, "--org");
    const token = flag(args, "--token");
    if (!org || !token) return usage(io);
    const result = connectLocalMcp({
      org,
      token,
      baseUrl: flag(args, "--base-url"),
      agentSlug: flag(args, "--agent-slug"),
    });
    io.stdout(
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
    return 0;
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
    io.stdout(JSON.stringify(snippets, null, 2));
    return 0;
  }

  return usage(io);
}
