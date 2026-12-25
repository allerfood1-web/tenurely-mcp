import { createHash, randomUUID } from "node:crypto";
import { LEVEL_RANK, type AutonomyLevel } from "@tenurely/shared";

/**
 * Storage contract used by the governance MCP tools.
 *
 * The hosted Tenurely platform implements this contract against its own
 * database. This package ships an in-memory implementation for local runs,
 * tests, and embedding the governance server in your own process.
 */
export type GovernanceAgentRecord = {
  id: string;
  orgId: string;
  status: string;
};

export type TenureStatus = {
  agentId: string;
  orgId: string;
  status: string;
  tier: number;
  level: AutonomyLevel;
  remainingMonthlyBudgetUsd: number;
  monthlyBudgetUsd: number;
  allowedScopes: string[];
  probation: boolean;
};

export type ScopeElevationInput = {
  orgId: string;
  agentId: string;
  reason: string;
  traceId: string;
  requestedScope: string;
};

export type ScopeElevationResult =
  | {
      ok: true;
      approvalId: string;
      status: "pending";
      traceId: string;
      receiptHash: string;
    }
  | { ok: false; error: "agent_not_found" };

export type OutcomeMetricInput = {
  orgId: string;
  agentId: string;
  traceId: string;
  metricName: string;
  value: number;
  unit: string;
};

export type OutcomeMetricRecord = OutcomeMetricInput & {
  id: string;
  recordedAt: string;
};

export type OutcomeMetricResult =
  | { ok: true; metric: OutcomeMetricRecord }
  | { ok: false; error: "trace_not_found" };

export interface GovernanceBackend {
  /** Resolve the agent that owns a bearer token, or null when the token is missing, unknown, or revoked. */
  authenticateAgent(token: string | undefined): Promise<GovernanceAgentRecord | null>;
  getTenureStatus(agentId: string, orgId: string): Promise<TenureStatus | null>;
  requestScopeElevation(input: ScopeElevationInput): Promise<ScopeElevationResult>;
  reportOutcomeMetric(input: OutcomeMetricInput): Promise<OutcomeMetricResult>;
}

export type MemoryAgentSeed = {
  id: string;
  orgId: string;
  /** Bearer token the agent presents. Only its SHA-256 hash is kept. */
  token: string;
  status?: string;
  monthlyBudgetUsd?: number;
  spentUsd?: number;
  /** Autonomy level per action type. The tier is the lowest level across them. */
  levels?: AutonomyLevel[];
  /** Granted scopes as "mcpServer.toolName". */
  grants?: string[];
  /** Trace IDs (or tool-call IDs) that outcome metrics may attach to. */
  traceIds?: string[];
};

export type MemoryApprovalRequest = ScopeElevationInput & {
  id: string;
  status: "pending";
  createdAt: string;
};

const LEVELS: AutonomyLevel[] = ["probation", "standard", "trusted", "senior"];

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function asLevel(value: string): AutonomyLevel {
  return LEVELS.includes(value as AutonomyLevel) ? (value as AutonomyLevel) : "probation";
}

type StoredAgent = {
  id: string;
  orgId: string;
  status: string;
  monthlyBudgetUsd: number;
  spentUsd: number;
  levels: AutonomyLevel[];
  grants: string[];
  traceIds: Set<string>;
};

export class MemoryGovernanceBackend implements GovernanceBackend {
  private readonly agents = new Map<string, StoredAgent>();
  private readonly tokenHashes = new Map<string, string>();
  readonly approvals: MemoryApprovalRequest[] = [];
  readonly outcomes: OutcomeMetricRecord[] = [];

  registerAgent(seed: MemoryAgentSeed): GovernanceAgentRecord {
    const agent: StoredAgent = {
      id: seed.id,
      orgId: seed.orgId,
      status: seed.status ?? "active",
      monthlyBudgetUsd: seed.monthlyBudgetUsd ?? 0,
      spentUsd: seed.spentUsd ?? 0,
      levels: seed.levels ?? [],
      grants: seed.grants ?? [],
      traceIds: new Set(seed.traceIds ?? []),
    };
    this.agents.set(agent.id, agent);
    this.tokenHashes.set(sha256Hex(seed.token), agent.id);
    return { id: agent.id, orgId: agent.orgId, status: agent.status };
  }

  /** Record a trace ID that the agent may later attach an outcome metric to. */
  recordTrace(agentId: string, traceId: string): void {
    this.agents.get(agentId)?.traceIds.add(traceId);
  }

  async authenticateAgent(token: string | undefined): Promise<GovernanceAgentRecord | null> {
    if (!token) return null;
    const agentId = this.tokenHashes.get(sha256Hex(token));
    if (!agentId) return null;
    const agent = this.agents.get(agentId);
    if (!agent || agent.status === "terminated") return null;
    return { id: agent.id, orgId: agent.orgId, status: agent.status };
  }

  async getTenureStatus(agentId: string, orgId: string): Promise<TenureStatus | null> {
    const agent = this.agents.get(agentId);
    if (!agent || agent.orgId !== orgId) return null;
    const ranks = agent.levels.map((level) => LEVEL_RANK[asLevel(level)] ?? 0);
    const tier = ranks.length === 0 ? 0 : Math.min(...ranks);
    const monthly = Number(agent.monthlyBudgetUsd ?? 0);
    const spent = Number(agent.spentUsd ?? 0);
    return {
      agentId: agent.id,
      orgId: agent.orgId,
      status: agent.status,
      tier,
      level: LEVELS[tier] ?? "probation",
      remainingMonthlyBudgetUsd: Math.max(0, Math.round((monthly - spent) * 100) / 100),
      monthlyBudgetUsd: monthly,
      allowedScopes: [...agent.grants],
      probation: tier === 0 || agent.status === "throttled",
    };
  }

  async requestScopeElevation(input: ScopeElevationInput): Promise<ScopeElevationResult> {
    const agent = this.agents.get(input.agentId);
    if (!agent || agent.orgId !== input.orgId) return { ok: false, error: "agent_not_found" };
    const approval: MemoryApprovalRequest = {
      ...input,
      id: randomUUID(),
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    this.approvals.push(approval);
    const receiptHash = sha256Hex(
      JSON.stringify({
        approval_id: approval.id,
        agent_id: agent.id,
        org_id: agent.orgId,
        trace_id: input.traceId,
        requested_scope: input.requestedScope,
        status: approval.status,
        created_at: approval.createdAt,
      }),
    );
    return {
      ok: true,
      approvalId: approval.id,
      status: approval.status,
      traceId: input.traceId,
      receiptHash,
    };
  }

  async reportOutcomeMetric(input: OutcomeMetricInput): Promise<OutcomeMetricResult> {
    const agent = this.agents.get(input.agentId);
    if (!agent || agent.orgId !== input.orgId || !agent.traceIds.has(input.traceId)) {
      return { ok: false, error: "trace_not_found" };
    }
    const metric: OutcomeMetricRecord = {
      ...input,
      id: randomUUID(),
      recordedAt: new Date().toISOString(),
    };
    this.outcomes.push(metric);
    return { ok: true, metric };
  }
}
