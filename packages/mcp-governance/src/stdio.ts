#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MemoryGovernanceBackend, type MemoryAgentSeed } from "./backend";
import { closeGovernanceMcpServer, createGovernanceMcpServer } from "./server";

/**
 * Local stdio server backed by the in-memory backend.
 *
 * Optional: TENURELY_AGENTS_FILE points at a JSON array of MemoryAgentSeed
 * objects ({ id, orgId, token, status?, monthlyBudgetUsd?, spentUsd?, levels?, grants?, traceIds? }).
 * The presented bearer token is read from TENURELY_AGENT_TOKEN.
 */
function loadBackend(): MemoryGovernanceBackend {
  const backend = new MemoryGovernanceBackend();
  const file = process.env.TENURELY_AGENTS_FILE?.trim();
  if (!file) return backend;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!Array.isArray(parsed)) throw new Error("TENURELY_AGENTS_FILE must contain a JSON array");
  for (const seed of parsed as MemoryAgentSeed[]) backend.registerAgent(seed);
  return backend;
}

async function main() {
  const backend = loadBackend();
  const token = process.env.TENURELY_AGENT_TOKEN;
  const server = createGovernanceMcpServer({ backend, token });
  const transport = new StdioServerTransport();
  const shutdown = async () => {
    await transport.close();
    await closeGovernanceMcpServer(server);
  };
  process.on("SIGINT", () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.on("SIGTERM", () => {
    void shutdown().finally(() => process.exit(0));
  });
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "mcp_governance_failed");
  process.exit(1);
});
