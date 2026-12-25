export const QUICK_CONNECT_SERVERS = [
  "stripe",
  "github",
  "slack",
  "linear",
  "notion",
  "supabase",
  "hubspot",
  "vercel",
] as const;
export type QuickConnectServer = (typeof QUICK_CONNECT_SERVERS)[number];

export const QUICK_CONNECT_CLIENTS = ["claude", "cursor", "claude-code", "windsurf", "codex"] as const;
export type QuickConnectClient = (typeof QUICK_CONNECT_CLIENTS)[number];

export const QUICK_CONNECT_POLICIES = ["fintech-strict", "engineering-balanced", "read-only-audit"] as const;
export type QuickConnectPolicy = (typeof QUICK_CONNECT_POLICIES)[number];

export const QUICK_CONNECT_SERVER_LABELS: Record<QuickConnectServer, string> = {
  stripe: "Stripe",
  github: "GitHub",
  slack: "Slack",
  linear: "Linear",
  notion: "Notion",
  supabase: "Supabase / Postgres",
  hubspot: "HubSpot",
  vercel: "Vercel",
};

export const QUICK_CONNECT_CLIENT_LABELS: Record<QuickConnectClient, string> = {
  claude: "Claude Desktop",
  cursor: "Cursor",
  "claude-code": "Claude Code",
  windsurf: "Windsurf",
  codex: "Codex / CLI",
};

export const QUICK_CONNECT_POLICY_LABELS: Record<QuickConnectPolicy, string> = {
  "fintech-strict": "Fintech Strict",
  "engineering-balanced": "Engineering Balanced",
  "read-only-audit": "Read-Only Audit",
};

export const QUICK_CONNECT_CONFIG_PATHS: Record<QuickConnectClient, string> = {
  claude: "claude_desktop_config.json",
  cursor: ".cursor/mcp.json",
  "claude-code": "~/.claude.json",
  windsurf: "~/.codeium/windsurf/mcp_config.json",
  codex: "~/.codex/config.toml",
};

const PROXY = "https://<host>/api/gateway/mcp/<agent-slug>";

export function isQuickConnectServer(value: string | undefined): value is QuickConnectServer {
  return QUICK_CONNECT_SERVERS.includes(value as QuickConnectServer);
}

export function isQuickConnectClient(value: string | undefined): value is QuickConnectClient {
  return QUICK_CONNECT_CLIENTS.includes(value as QuickConnectClient);
}

export function isQuickConnectPolicy(value: string | undefined): value is QuickConnectPolicy {
  return QUICK_CONNECT_POLICIES.includes(value as QuickConnectPolicy);
}

export function quickConnectCliOneLiner(input: {
  server: QuickConnectServer;
  client: QuickConnectClient;
  policy: QuickConnectPolicy;
}): string {
  return `npx @tenurely/cli connect --server ${input.server} --client ${input.client} --policy ${input.policy}`;
}

export function quickConnectConfigPath(client: QuickConnectClient): string {
  return QUICK_CONNECT_CONFIG_PATHS[client];
}

function gatewayHeaders(server: QuickConnectServer, policy: QuickConnectPolicy) {
  return {
    Authorization: "Bearer ${TENURELY_AGENT_TOKEN}",
    "X-Tenurely-Upstream": server,
    "X-Tenurely-Policy": policy,
  };
}

function renderCodexToml(server: QuickConnectServer, policy: QuickConnectPolicy): string {
  return `[mcp_servers.${server}]
url = "${PROXY}"
bearer_token_env_var = "TENURELY_AGENT_TOKEN"
http_headers = { "X-Tenurely-Upstream" = "${server}", "X-Tenurely-Policy" = "${policy}" }
`;
}

export function renderQuickConnectConfig(input: {
  server: QuickConnectServer;
  client: QuickConnectClient;
  policy: QuickConnectPolicy;
}): string {
  const headers = gatewayHeaders(input.server, input.policy);
  if (input.client === "claude") {
    return JSON.stringify(
      {
        mcpServers: {
          [input.server]: {
            command: "npx",
            args: [
              "-y",
              "mcp-remote",
              PROXY,
              "--header",
              "Authorization: Bearer ${TENURELY_AGENT_TOKEN}",
              "--header",
              `X-Tenurely-Upstream: ${input.server}`,
              "--header",
              `X-Tenurely-Policy: ${input.policy}`,
            ],
          },
        },
      },
      null,
      2,
    );
  }
  if (input.client === "claude-code") {
    return JSON.stringify(
      {
        mcpServers: {
          [input.server]: {
            type: "http",
            url: PROXY,
            headers,
          },
        },
      },
      null,
      2,
    );
  }
  if (input.client === "windsurf") {
    return JSON.stringify(
      {
        mcpServers: {
          [input.server]: {
            serverUrl: PROXY,
            headers,
          },
        },
      },
      null,
      2,
    );
  }
  if (input.client === "codex") {
    return renderCodexToml(input.server, input.policy);
  }
  return JSON.stringify(
    {
      mcpServers: {
        [input.server]: {
          url: PROXY,
          headers,
        },
      },
    },
    null,
    2,
  );
}

export function renderQuickConnectPayload(input: {
  server: QuickConnectServer;
  client: QuickConnectClient;
  policy: QuickConnectPolicy;
}) {
  const configText = renderQuickConnectConfig(input);
  return {
    server: input.server,
    serverLabel: QUICK_CONNECT_SERVER_LABELS[input.server],
    client: input.client,
    clientLabel: QUICK_CONNECT_CLIENT_LABELS[input.client],
    policy: input.policy,
    policyLabel: QUICK_CONNECT_POLICY_LABELS[input.policy],
    configPath: quickConnectConfigPath(input.client),
    configFormat: input.client === "codex" ? "toml" : "json",
    cli: quickConnectCliOneLiner(input),
    config: input.client === "codex" ? configText : (JSON.parse(configText) as unknown),
  };
}
