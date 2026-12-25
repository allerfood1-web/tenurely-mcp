import { decideToolCall } from "./autonomy";
import type { ActionType, AutonomyLevel } from "./constants";
import { TIER_LABELS } from "./earned-autonomy";
import { sha256HexSync, stableStringify } from "./schema-pin";

export const DELEGATION_TIER_SCORES = {
  senior: 92.3,
  trusted: 86.8,
  standard: 76.1,
  probation: 58.4,
} as const;

export type DelegationTier = keyof typeof DELEGATION_TIER_SCORES;

export const DELEGATION_TIERS = [
  { id: "senior", label: "Senior Autonomous", score: DELEGATION_TIER_SCORES.senior },
  { id: "trusted", label: "Trusted", score: DELEGATION_TIER_SCORES.trusted },
  { id: "standard", label: "Standard", score: DELEGATION_TIER_SCORES.standard },
  { id: "probation", label: "Probation", score: DELEGATION_TIER_SCORES.probation },
] as const;

export const DELEGATION_TOOL_PRESETS = [
  {
    id: "stripe.refund_charge",
    label: "stripe.refund_charge · $450",
    mcpServer: "stripe",
    toolName: "refund_charge",
    actionType: "write" as const satisfies ActionType,
    critical: true,
    resource: "$450",
  },
  {
    id: "github.merge_pull_request",
    label: "github.merge_pull_request · main",
    mcpServer: "github",
    toolName: "merge_pull_request",
    actionType: "destructive" as const satisfies ActionType,
    critical: true,
    resource: "main",
  },
  {
    id: "postgres.read_analytics",
    label: "postgres.read_analytics · prod_replica",
    mcpServer: "postgres",
    toolName: "read_analytics",
    actionType: "read" as const satisfies ActionType,
    critical: false,
    resource: "prod_replica",
  },
] as const;

export type DelegationToolId = (typeof DELEGATION_TOOL_PRESETS)[number]["id"];

export const DELEGATION_FORMULA = "effectiveScore = min(callerScore, delegateScore)";
export const CASCADE_REVOCATION_STATUS = "REVOKED · CASCADE";
export const CASCADE_REVOCATION_LATENCY_LABEL = "<10 ms";

export type DelegationHopId = "root" | "delegate" | "tool";

export type DelegationHop = {
  id: DelegationHopId;
  label: string;
  score: number | null;
  tier: DelegationTier | null;
  tierLabel: string | null;
  status: "ACTIVE" | typeof CASCADE_REVOCATION_STATUS;
};

export type DelegationChainInput = {
  callerTier: DelegationTier;
  delegateTier: DelegationTier;
  tool: DelegationToolId;
  revoked: boolean;
};

export type DelegationVerdict = "ALLOWED" | "APPROVAL REQUIRED" | "DENIED · FAIL-CLOSED" | typeof CASCADE_REVOCATION_STATUS;

export type DelegationChainResult = {
  callerTier: DelegationTier;
  delegateTier: DelegationTier;
  callerScore: number;
  delegateScore: number;
  effectiveScore: number;
  effectiveTier: DelegationTier;
  effectiveTierLabel: string;
  formula: typeof DELEGATION_FORMULA;
  attenuated: boolean;
  tool: DelegationToolId;
  toolLabel: string;
  hops: DelegationHop[];
  revoked: boolean;
  cascadeLatencyLabel: typeof CASCADE_REVOCATION_LATENCY_LABEL | null;
  decision: "allow" | "require_approval" | "deny";
  verdict: DelegationVerdict;
  receiptHash: string;
};

export function isDelegationTier(value: string): value is DelegationTier {
  return value in DELEGATION_TIER_SCORES;
}

export function isDelegationToolId(value: string): value is DelegationToolId {
  return DELEGATION_TOOL_PRESETS.some((item) => item.id === value);
}

export function scoreForDelegationTier(tier: DelegationTier): number {
  return DELEGATION_TIER_SCORES[tier];
}

/** Canonical Tenurely score-to-tier map used by the delegation inspector. */
export function tierFromDelegationScore(score: number): DelegationTier {
  if (score >= 90) return "senior";
  if (score >= 80) return "trusted";
  if (score >= 65) return "standard";
  return "probation";
}

/** Monotonic attenuation: the chain never inherits the higher of the two scores. */
export function attenuateDelegationScore(callerScore: number, delegateScore: number): number {
  return Math.min(callerScore, delegateScore);
}

function toolPreset(tool: DelegationToolId) {
  const preset = DELEGATION_TOOL_PRESETS.find((item) => item.id === tool);
  if (!preset) throw new Error(`Unknown delegation tool: ${tool}`);
  return preset;
}

function verdictFor(decision: DelegationChainResult["decision"], revoked: boolean): DelegationVerdict {
  if (revoked) return CASCADE_REVOCATION_STATUS;
  if (decision === "allow") return "ALLOWED";
  if (decision === "require_approval") return "APPROVAL REQUIRED";
  return "DENIED · FAIL-CLOSED";
}

function hopStatus(revoked: boolean): DelegationHop["status"] {
  return revoked ? CASCADE_REVOCATION_STATUS : "ACTIVE";
}

export function evaluateDelegationChain(input: DelegationChainInput): DelegationChainResult {
  const callerScore = scoreForDelegationTier(input.callerTier);
  const delegateScore = scoreForDelegationTier(input.delegateTier);
  const effectiveScore = attenuateDelegationScore(callerScore, delegateScore);
  const effectiveTier = tierFromDelegationScore(effectiveScore);
  const preset = toolPreset(input.tool);
  const decision = input.revoked
    ? "deny"
    : decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: preset.actionType,
        level: effectiveTier as AutonomyLevel,
        toolCritical: preset.critical,
      });
  const hops: DelegationHop[] = [
    {
      id: "root",
      label: "Root Orchestrator",
      score: callerScore,
      tier: input.callerTier,
      tierLabel: TIER_LABELS[input.callerTier],
      status: hopStatus(input.revoked),
    },
    {
      id: "delegate",
      label: "Delegate Sub-Agent",
      score: delegateScore,
      tier: input.delegateTier,
      tierLabel: TIER_LABELS[input.delegateTier],
      status: hopStatus(input.revoked),
    },
    {
      id: "tool",
      label: "MCP Tool Execution",
      score: effectiveScore,
      tier: effectiveTier,
      tierLabel: TIER_LABELS[effectiveTier],
      status: hopStatus(input.revoked),
    },
  ];
  const unsigned = {
    callerTier: input.callerTier,
    delegateTier: input.delegateTier,
    callerScore,
    delegateScore,
    effectiveScore,
    effectiveTier,
    tool: input.tool,
    resource: preset.resource,
    revoked: input.revoked,
    decision,
    hops: hops.map((hop) => ({ id: hop.id, status: hop.status, score: hop.score })),
  };
  return {
    callerTier: input.callerTier,
    delegateTier: input.delegateTier,
    callerScore,
    delegateScore,
    effectiveScore,
    effectiveTier,
    effectiveTierLabel: TIER_LABELS[effectiveTier],
    formula: DELEGATION_FORMULA,
    attenuated: effectiveScore < Math.max(callerScore, delegateScore),
    tool: input.tool,
    toolLabel: preset.label,
    hops,
    revoked: input.revoked,
    cascadeLatencyLabel: input.revoked ? CASCADE_REVOCATION_LATENCY_LABEL : null,
    decision,
    verdict: verdictFor(decision, input.revoked),
    receiptHash: sha256HexSync(stableStringify(unsigned)),
  };
}
