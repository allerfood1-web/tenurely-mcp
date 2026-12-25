export const TRUST_WEIGHTS = {
  success: 0.35,
  compliance: 0.3,
  approval: 0.15,
  efficiency: 0.1,
  streak: 0.1,
} as const;

export const TRUST_PILLARS = [
  {
    id: "success",
    label: "Execution Reliability",
    weight: TRUST_WEIGHTS.success,
    definition: "Success rate over governed calls in the scoring window.",
  },
  {
    id: "compliance",
    label: "Policy Compliance",
    weight: TRUST_WEIGHTS.compliance,
    definition: "Share of governed calls that stayed in scope and were not blocked.",
  },
  {
    id: "approval",
    label: "Human Approval Alignment",
    weight: TRUST_WEIGHTS.approval,
    definition: "Approval acceptance rate. Overrides and rejected approvals lower the pillar.",
  },
  {
    id: "efficiency",
    label: "Cost & Latency Efficiency",
    weight: TRUST_WEIGHTS.efficiency,
    definition: "Half budget adherence, half p95 latency against the org target.",
  },
  {
    id: "streak",
    label: "Incident-Free Streak",
    weight: TRUST_WEIGHTS.streak,
    definition: "14-day and 30-day clean-run bonus, minus explicit critical-violation decay.",
  },
] as const;

export const DEFAULT_LATENCY_TARGET_MS = 800;
export const SAFETY_FLOOR = 40;
export const PROMOTION_THRESHOLD = 75;

export type TrustSignals = {
  successRate: number;
  complianceRate: number;
  approvalAcceptanceRate: number;
  costEfficiency: number;
  incidentFreeStreak?: number;
  recentCriticalViolations: number;
};

export type TrustComponent = {
  weight: number;
  value: number;
  contribution: number;
};

export type TrustScoreResult = {
  score: number;
  safetyScore: number;
  safetyFloorApplied: boolean;
  components: {
    success: TrustComponent;
    compliance: TrustComponent;
    approval: TrustComponent;
    efficiency: TrustComponent;
    streak: TrustComponent;
  };
  promotionEligible: boolean;
  demoteImmediately: boolean;
  reason: string;
};

export type TrustCountInput = {
  total: number;
  success: number;
  denied: number;
  approvalsRequested: number;
  approvalsAccepted: number;
  costUsd: number;
  budgetUsd: number;
  recentCriticalViolations: number;
  p95LatencyMs?: number | null;
  latencyTargetMs?: number;
  cleanDays?: number;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function component(weight: number, value: number): TrustComponent {
  return { weight, value, contribution: round2(weight * value * 100) };
}

/**
 * 14d / 30d clean-run bonus minus explicit critical-violation decay.
 * A live critical violation collapses the streak to 0 before the safety floor.
 */
export function computeIncidentFreeStreak(input: {
  cleanDays: number;
  recentCriticalViolations: number;
}): number {
  if (input.recentCriticalViolations > 0) {
    return clamp01(0.2 - 0.1 * (input.recentCriticalViolations - 1));
  }
  const days = Math.max(0, input.cleanDays);
  if (days >= 30) return 1;
  if (days >= 14) return 0.85;
  return clamp01(0.5 + 0.35 * (days / 14));
}

export function computeCostLatencyEfficiency(input: {
  costUsd: number;
  budgetUsd: number;
  p95LatencyMs?: number | null;
  latencyTargetMs?: number;
}): number {
  const costScore =
    input.budgetUsd <= 0 ? 1 : clamp01(1 - Math.min(input.costUsd / input.budgetUsd, 1) * 0.5);
  const target = input.latencyTargetMs ?? DEFAULT_LATENCY_TARGET_MS;
  const p95 = input.p95LatencyMs;
  const latencyScore =
    p95 == null || !Number.isFinite(p95) || p95 <= 0 ? 1 : p95 <= target ? 1 : clamp01(target / p95);
  return clamp01(0.5 * costScore + 0.5 * latencyScore);
}

/**
 * Deterministic, explainable trust score in [0, 100].
 * Weights: reliability 35, compliance 30, approval 15, efficiency 10, streak 10.
 * A recent critical safety/drift/injection violation applies a hard safety floor
 * and requires immediate demotion. Promotions stay slow and still need human sign-off.
 */
export function computeTrustScore(signals: TrustSignals): TrustScoreResult {
  const success = clamp01(signals.successRate);
  const compliance = clamp01(signals.complianceRate);
  const approval = clamp01(signals.approvalAcceptanceRate);
  const efficiency = clamp01(signals.costEfficiency);
  const streak = clamp01(
    signals.incidentFreeStreak ??
      computeIncidentFreeStreak({
        cleanDays: signals.recentCriticalViolations > 0 ? 0 : 30,
        recentCriticalViolations: signals.recentCriticalViolations,
      }),
  );

  const components = {
    success: component(TRUST_WEIGHTS.success, success),
    compliance: component(TRUST_WEIGHTS.compliance, compliance),
    approval: component(TRUST_WEIGHTS.approval, approval),
    efficiency: component(TRUST_WEIGHTS.efficiency, efficiency),
    streak: component(TRUST_WEIGHTS.streak, streak),
  };

  const raw =
    components.success.contribution +
    components.compliance.contribution +
    components.approval.contribution +
    components.efficiency.contribution +
    components.streak.contribution;

  const safetyScore = round2(compliance * 100);
  const safetyFloorApplied = signals.recentCriticalViolations > 0 || safetyScore < SAFETY_FLOOR;
  const score = round2(safetyFloorApplied ? Math.min(raw, SAFETY_FLOOR) : raw);
  const demoteImmediately = safetyFloorApplied;
  const promotionEligible = !safetyFloorApplied && score >= PROMOTION_THRESHOLD;

  return {
    score,
    safetyScore,
    safetyFloorApplied,
    components,
    promotionEligible,
    demoteImmediately,
    reason: safetyFloorApplied
      ? "Safety floor applied after a critical violation or weak compliance; promotion blocked."
      : promotionEligible
        ? "Score meets the promotion threshold; human sign-off is still required."
        : "Score is below the promotion threshold.",
  };
}

export function signalsFromCounts(input: TrustCountInput): TrustSignals {
  const total = Math.max(input.total, 0);
  const cleanDays =
    input.cleanDays ?? (input.recentCriticalViolations > 0 ? 0 : total === 0 ? 0 : 30);
  return {
    successRate: total === 0 ? 1 : input.success / total,
    complianceRate: total === 0 ? 1 : 1 - input.denied / total,
    approvalAcceptanceRate:
      input.approvalsRequested === 0 ? 1 : input.approvalsAccepted / input.approvalsRequested,
    costEfficiency: computeCostLatencyEfficiency({
      costUsd: input.costUsd,
      budgetUsd: input.budgetUsd,
      p95LatencyMs: input.p95LatencyMs,
      latencyTargetMs: input.latencyTargetMs,
    }),
    incidentFreeStreak: computeIncidentFreeStreak({
      cleanDays,
      recentCriticalViolations: input.recentCriticalViolations,
    }),
    recentCriticalViolations: input.recentCriticalViolations,
  };
}
