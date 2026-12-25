export type TrustSignals = {
  successRate: number;
  complianceRate: number;
  approvalAcceptanceRate: number;
  costEfficiency: number;
  recentCriticalViolations: number;
};

export type TrustScoreResult = {
  score: number;
  safetyScore: number;
  safetyFloorApplied: boolean;
  components: {
    success: { weight: number; value: number; contribution: number };
    compliance: { weight: number; value: number; contribution: number };
    approval: { weight: number; value: number; contribution: number };
    efficiency: { weight: number; value: number; contribution: number };
  };
  promotionEligible: boolean;
  demoteImmediately: boolean;
  reason: string;
};

const WEIGHTS = {
  success: 0.35,
  compliance: 0.3,
  approval: 0.2,
  efficiency: 0.15,
} as const;

const SAFETY_FLOOR = 40;
const PROMOTION_THRESHOLD = 75;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Deterministic, explainable trust score in [0, 100].
 * A recent critical safety/drift/injection violation applies a hard safety floor
 * and requires immediate demotion. Promotions stay slow and still need human sign-off.
 */
export function computeTrustScore(signals: TrustSignals): TrustScoreResult {
  const success = clamp01(signals.successRate);
  const compliance = clamp01(signals.complianceRate);
  const approval = clamp01(signals.approvalAcceptanceRate);
  const efficiency = clamp01(signals.costEfficiency);

  const components = {
    success: { weight: WEIGHTS.success, value: success, contribution: WEIGHTS.success * success * 100 },
    compliance: {
      weight: WEIGHTS.compliance,
      value: compliance,
      contribution: WEIGHTS.compliance * compliance * 100,
    },
    approval: { weight: WEIGHTS.approval, value: approval, contribution: WEIGHTS.approval * approval * 100 },
    efficiency: {
      weight: WEIGHTS.efficiency,
      value: efficiency,
      contribution: WEIGHTS.efficiency * efficiency * 100,
    },
  };

  const raw =
    components.success.contribution +
    components.compliance.contribution +
    components.approval.contribution +
    components.efficiency.contribution;

  const safetyScore = round2(compliance * 100);
  const safetyFloorApplied = signals.recentCriticalViolations > 0 || safetyScore < SAFETY_FLOOR;
  const score = round2(safetyFloorApplied ? Math.min(raw, SAFETY_FLOOR) : raw);
  const demoteImmediately = safetyFloorApplied;
  const promotionEligible = !safetyFloorApplied && score >= PROMOTION_THRESHOLD;

  return {
    score,
    safetyScore,
    safetyFloorApplied,
    components: {
      success: { ...components.success, contribution: round2(components.success.contribution) },
      compliance: { ...components.compliance, contribution: round2(components.compliance.contribution) },
      approval: { ...components.approval, contribution: round2(components.approval.contribution) },
      efficiency: { ...components.efficiency, contribution: round2(components.efficiency.contribution) },
    },
    promotionEligible,
    demoteImmediately,
    reason: safetyFloorApplied
      ? "Safety floor applied after a critical violation or weak compliance; promotion blocked."
      : promotionEligible
        ? "Score meets the promotion threshold; human sign-off is still required."
        : "Score is below the promotion threshold.",
  };
}

export function signalsFromCounts(input: {
  total: number;
  success: number;
  denied: number;
  approvalsRequested: number;
  approvalsAccepted: number;
  costUsd: number;
  budgetUsd: number;
  recentCriticalViolations: number;
}): TrustSignals {
  const total = Math.max(input.total, 0);
  return {
    successRate: total === 0 ? 1 : input.success / total,
    complianceRate: total === 0 ? 1 : 1 - input.denied / total,
    approvalAcceptanceRate:
      input.approvalsRequested === 0 ? 1 : input.approvalsAccepted / input.approvalsRequested,
    costEfficiency:
      input.budgetUsd <= 0 ? 1 : clamp01(1 - Math.min(input.costUsd / input.budgetUsd, 1) * 0.5),
    recentCriticalViolations: input.recentCriticalViolations,
  };
}
