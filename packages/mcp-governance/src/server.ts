import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GovernanceBackend } from "./backend";
import {
  getMyTenureStatusInput,
  reportOutcomeMetricInput,
  requestScopeElevationInput,
  runGetMyTenureStatus,
  runReportOutcomeMetric,
  runRequestScopeElevation,
  toolError,
  toolResult,
  type GovernanceAuth,
} from "./tools";

export const GOVERNANCE_SERVER_NAME = "tenurely-mcp-governance";
export const GOVERNANCE_SERVER_VERSION = "0.1.0";

export function createGovernanceMcpServer(auth: GovernanceAuth): McpServer {
  const server = new McpServer({
    name: GOVERNANCE_SERVER_NAME,
    version: GOVERNANCE_SERVER_VERSION,
  });

  server.registerTool(
    "get_my_tenure_status",
    {
      title: "Get my tenure status",
      description:
        "Return this agent's current tier (0-3), remaining monthly dollar budget, allowed scopes, and probation status.",
      inputSchema: getMyTenureStatusInput.shape,
    },
    async () => {
      try {
        return toolResult(await runGetMyTenureStatus(auth));
      } catch (error) {
        return toolError(error instanceof Error ? error.message : "tenure_status_failed");
      }
    },
  );

  server.registerTool(
    "request_scope_elevation",
    {
      title: "Request scope elevation",
      description: "Create a human-manager approval request linked to a trace ID.",
      inputSchema: requestScopeElevationInput.shape,
    },
    async (args) => {
      try {
        return toolResult(await runRequestScopeElevation(auth, args));
      } catch (error) {
        return toolError(error instanceof Error ? error.message : "elevation_failed");
      }
    },
  );

  server.registerTool(
    "report_outcome_metric",
    {
      title: "Report outcome metric",
      description: "Attach a verified business outcome to a trace ID for ROI calculations.",
      inputSchema: reportOutcomeMetricInput.shape,
    },
    async (args) => {
      try {
        return toolResult(await runReportOutcomeMetric(auth, args));
      } catch (error) {
        return toolError(error instanceof Error ? error.message : "outcome_failed");
      }
    },
  );

  return server;
}

export async function closeGovernanceMcpServer(server: McpServer): Promise<void> {
  await server.close();
}

export type { GovernanceBackend };
