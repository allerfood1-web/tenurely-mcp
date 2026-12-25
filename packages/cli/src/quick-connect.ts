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

export const QUICK_CONNECT_CLIENTS = ["claude", "cursor", "windsurf", "openai", "http"] as const;
export type QuickConnectClient = (typeof QUICK_CONNECT_CLIENTS)[number];

export const QUICK_CONNECT_POLICIES = ["read-only", "approval-on-writes", "tier-gated"] as const;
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
  windsurf: "Windsurf",
  openai: "OpenAI Agents SDK",
  http: "Streamable HTTP",
};

export const QUICK_CONNECT_POLICY_LABELS: Record<QuickConnectPolicy, string> = {
  "read-only": "Read-Only",
  "approval-on-writes": "Approval on Writes",
  "tier-gated": "Tier-Gated Autonomy",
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

function gatewayHeaders(server: QuickConnectServer, policy: QuickConnectPolicy) {
  return {
    Authorization: "Bearer ${TENURELY_AGENT_TOKEN}",
    "X-Tenurely-Upstream": server,
    "X-Tenurely-Policy": policy,
  };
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
  if (input.client === "openai") {
    return JSON.stringify(
      {
        mcpServers: {
          [input.server]: {
            type: "streamable-http",
            url: PROXY,
            headers,
          },
        },
      },
      null,
      2,
    );
  }
  if (input.client === "http") {
    return JSON.stringify(
      {
        transport: "streamable-http",
        url: PROXY,
        headers,
        upstream: input.server,
        policy: input.policy,
      },
      null,
      2,
    );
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
  return {
    server: input.server,
    serverLabel: QUICK_CONNECT_SERVER_LABELS[input.server],
    client: input.client,
    clientLabel: QUICK_CONNECT_CLIENT_LABELS[input.client],
    policy: input.policy,
    policyLabel: QUICK_CONNECT_POLICY_LABELS[input.policy],
    cli: quickConnectCliOneLiner(input),
    config: JSON.parse(renderQuickConnectConfig(input)) as unknown,
  };
}
