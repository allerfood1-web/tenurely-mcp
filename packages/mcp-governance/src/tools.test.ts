import { describe, expect, it } from "vitest";
import { MemoryGovernanceBackend } from "./backend";
import { createGovernanceMcpServer } from "./server";
import {
  reportOutcomeMetricInput,
  requestScopeElevationInput,
  runGetMyTenureStatus,
  runReportOutcomeMetric,
  runRequestScopeElevation,
} from "./tools";

function seeded() {
  const backend = new MemoryGovernanceBackend();
  backend.registerAgent({
    id: "agent-1",
    orgId: "org-1",
    token: "test-agent-token",
    monthlyBudgetUsd: 40,
    spentUsd: 12.5,
    levels: ["standard", "trusted"],
    grants: ["github.list_pull_requests"],
    traceIds: ["trace-1234"],
  });
  return backend;
}

describe("mcp governance tools", () => {
  it("registers the three Zod-validated tools on McpServer", () => {
    const server = createGovernanceMcpServer({
      backend: new MemoryGovernanceBackend(),
      token: undefined,
    });
    expect(server).toBeTruthy();
    expect(requestScopeElevationInput.safeParse({ reason: "short", trace_id: "t", requested_scope: "x" }).success).toBe(
      false,
    );
    expect(
      reportOutcomeMetricInput.safeParse({
        trace_id: "trace-1234",
        metric_name: "tickets_resolved",
        value: 4,
        unit: "count",
      }).success,
    ).toBe(true);
  });

  it("rejects a missing or unknown token", async () => {
    const backend = seeded();
    await expect(runGetMyTenureStatus({ backend, token: undefined })).rejects.toThrow("unauthenticated");
    await expect(runGetMyTenureStatus({ backend, token: "wrong-token" })).rejects.toThrow("unauthenticated");
  });

  it("returns tier, budget, and scopes for an authenticated agent", async () => {
    const backend = seeded();
    const status = await runGetMyTenureStatus({ backend, token: "test-agent-token" });
    expect(status.tier).toBe(1);
    expect(status.level).toBe("standard");
    expect(status.remainingMonthlyBudgetUsd).toBe(27.5);
    expect(status.allowedScopes).toEqual(["github.list_pull_requests"]);
    expect(status.probation).toBe(false);
  });

  it("creates a pending approval with a receipt hash for scope elevation", async () => {
    const backend = seeded();
    const result = await runRequestScopeElevation(
      { backend, token: "test-agent-token" },
      { reason: "Need write access for release notes", trace_id: "trace-1234", requested_scope: "github.create_release" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe("pending");
    expect(result.receiptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(backend.approvals).toHaveLength(1);
  });

  it("attaches outcome metrics only to known traces", async () => {
    const backend = seeded();
    const ok = await runReportOutcomeMetric(
      { backend, token: "test-agent-token" },
      { trace_id: "trace-1234", metric_name: "tickets_resolved", value: 4, unit: "count" },
    );
    expect(ok.ok).toBe(true);
    const missing = await runReportOutcomeMetric(
      { backend, token: "test-agent-token" },
      { trace_id: "trace-unknown", metric_name: "tickets_resolved", value: 1, unit: "count" },
    );
    expect(missing).toEqual({ ok: false, error: "trace_not_found" });
  });
});
