import { z } from "zod";
import type { GovernanceBackend } from "./backend";

export const getMyTenureStatusInput = z.object({});

export const requestScopeElevationInput = z.object({
  reason: z.string().min(8).max(500),
  trace_id: z.string().min(8).max(120),
  requested_scope: z.string().min(1).max(160),
});

export const reportOutcomeMetricInput = z.object({
  trace_id: z.string().min(8).max(120),
  metric_name: z.string().min(1).max(80),
  value: z.number().finite(),
  unit: z.string().min(1).max(40),
});

export type GovernanceAuth = {
  backend: GovernanceBackend;
  token: string | undefined;
};

async function requireAgent(auth: GovernanceAuth) {
  const agent = await auth.backend.authenticateAgent(auth.token);
  if (!agent) {
    const error = new Error("unauthenticated");
    (error as Error & { status: number }).status = 401;
    throw error;
  }
  return agent;
}

export async function runGetMyTenureStatus(auth: GovernanceAuth) {
  const agent = await requireAgent(auth);
  const status = await auth.backend.getTenureStatus(agent.id, agent.orgId);
  if (!status) throw new Error("agent_not_found");
  return status;
}

export async function runRequestScopeElevation(
  auth: GovernanceAuth,
  input: z.infer<typeof requestScopeElevationInput>,
) {
  const parsed = requestScopeElevationInput.parse(input);
  const agent = await requireAgent(auth);
  return auth.backend.requestScopeElevation({
    orgId: agent.orgId,
    agentId: agent.id,
    reason: parsed.reason,
    traceId: parsed.trace_id,
    requestedScope: parsed.requested_scope,
  });
}

export async function runReportOutcomeMetric(
  auth: GovernanceAuth,
  input: z.infer<typeof reportOutcomeMetricInput>,
) {
  const parsed = reportOutcomeMetricInput.parse(input);
  const agent = await requireAgent(auth);
  return auth.backend.reportOutcomeMetric({
    orgId: agent.orgId,
    agentId: agent.id,
    traceId: parsed.trace_id,
    metricName: parsed.metric_name,
    value: parsed.value,
    unit: parsed.unit,
  });
}

export function toolResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

export function toolError(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}
