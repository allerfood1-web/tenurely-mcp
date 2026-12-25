import { emptyTrackRecord, type ActionTrackRecord } from "./autonomy";
import {
  diagnosePromotionBottleneck,
  evaluateEarnedAutonomy,
  TIER_LABELS,
  type EarnedAutonomySnapshot,
} from "./earned-autonomy";
import {
  computeAuditableRoi,
  computeQualityDiscount,
  DEFAULT_BENCHMARK_MINUTES,
  DEFAULT_HOURLY_RATE_USD,
} from "./roi-formula";
import {
  computeCostLatencyEfficiency,
  computeIncidentFreeStreak,
  computeTrustScore,
  type TrustScoreResult,
} from "./trust-score";
import type { AutonomyLevel } from "./constants";

export type AutonomyForecastInput = {
  monthlyGovernedCalls: number;
  hourlyRateUsd: number;
  executionSuccessRate: number;
  overrideRate: number;
  avgCostPerCallUsd: number;
  benchmarkMinutes?: number;
  currentLevel?: AutonomyLevel;
};

export type MonthlyRoiPoint = {
  month: number;
  label: string;
  netRoiUsd: number;
  cumulativeNetRoiUsd: number;
  spendUsd: number;
};

export type AutonomyForecast = {
  trust: TrustScoreResult;
  projectedTier: AutonomyLevel;
  projectedTierLabel: string;
  daysToPromotion: number | null;
  daysToPromotionLabel: string;
  snapshot: EarnedAutonomySnapshot;
  bottleneck: ReturnType<typeof diagnosePromotionBottleneck>;
  monthly: MonthlyRoiPoint[];
  yearNetRoiUsd: number;
  monthlySpendUsd: number;
  lowSample: boolean;
  mapping: string;
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function finiteNonNegative(value: number, fallback = 0): number {
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

/**
 * Map the five operator inputs onto the production trust, earned-autonomy, and ROI engines.
 * Reliability = execution success. Approval = 1 − override rate. Compliance = 1 − override rate.
 * Efficiency uses average cost against a 2× headroom budget. Streak uses the 14/30-day clean-run bonus
 * when success is high and overrides stay inside the Trusted gate.
 */
export function signalsFromForecastInputs(input: AutonomyForecastInput) {
  const successRate = clamp01(input.executionSuccessRate);
  const overrideRate = clamp01(input.overrideRate);
  const monthlyCalls = finiteNonNegative(input.monthlyGovernedCalls);
  const avgCost = finiteNonNegative(input.avgCostPerCallUsd);
  const spend = monthlyCalls * avgCost;
  const cleanDays = successRate >= 0.95 && overrideRate < 0.03 ? 30 : successRate >= 0.9 ? 14 : 7;
  return {
    successRate,
    complianceRate: clamp01(1 - overrideRate),
    approvalAcceptanceRate: clamp01(1 - overrideRate),
    costEfficiency: computeCostLatencyEfficiency({
      costUsd: spend,
      budgetUsd: Math.max(spend * 2, 0.01),
    }),
    incidentFreeStreak: computeIncidentFreeStreak({
      cleanDays,
      recentCriticalViolations: 0,
    }),
    recentCriticalViolations: 0,
    cleanDays,
  };
}

export function trackRecordFromForecastInputs(input: AutonomyForecastInput): ActionTrackRecord {
  const monthlyCalls = Math.round(finiteNonNegative(input.monthlyGovernedCalls));
  const successRate = clamp01(input.executionSuccessRate);
  const overrideRate = clamp01(input.overrideRate);
  const approvedActions = Math.round(monthlyCalls * successRate);
  const overrides = Math.round(monthlyCalls * overrideRate);
  const errors = Math.max(0, monthlyCalls - approvedActions);
  const cleanDays =
    successRate >= 0.95 && overrideRate < 0.03 ? 30 : successRate >= 0.9 ? 14 : 7;
  return {
    ...emptyTrackRecord("write"),
    totalActions: monthlyCalls,
    approvedActions,
    overrides,
    errors,
    incidentsIn14Days: cleanDays >= 14 ? 0 : 1,
    incidentsIn30Days: cleanDays >= 30 ? 0 : 1,
  };
}

function projectTier(record: ActionTrackRecord, trustScore: number): AutonomyLevel {
  let level: AutonomyLevel = "probation";
  for (let step = 0; step < 3; step += 1) {
    const snapshot = evaluateEarnedAutonomy({ currentLevel: level, record, trustScore });
    if (!snapshot.eligible || !snapshot.nextLevel) return level;
    level = snapshot.nextLevel;
  }
  return level;
}

function estimateDaysToPromotion(input: {
  snapshot: EarnedAutonomySnapshot;
  monthlyCalls: number;
}): { days: number | null; label: string } {
  const { snapshot, monthlyCalls } = input;
  if (snapshot.reasonCode === "HOLD_ALREADY_SENIOR") {
    return { days: 0, label: "Already at Senior Autonomous" };
  }
  if (snapshot.eligible) {
    return { days: 0, label: "Gates met · human sign-off required" };
  }
  if (snapshot.reasonCode === "HOLD_SAFETY_FLOOR") {
    return { days: null, label: "Blocked by the safety floor" };
  }
  const override = snapshot.criteria.find((row) => row.id === "override_rate");
  const trust = snapshot.criteria.find((row) => row.id === "trust_score");
  if (override && !override.met) {
    return { days: null, label: "Override rate is above the next-tier gate" };
  }
  if (trust && !trust.met) {
    return { days: null, label: "Trust score is below the next-tier gate" };
  }
  const daily = monthlyCalls / 30;
  const actions = snapshot.criteria.find((row) => row.id === "governed_actions");
  const incidents = snapshot.criteria.find((row) => row.id === "incident_free_days");
  const remainingActions = actions ? Math.max(0, actions.required - actions.current) : 0;
  const remainingDays = incidents ? Math.max(0, incidents.required - incidents.current) : 0;
  const actionDays = remainingActions <= 0 ? 0 : daily <= 0 ? null : Math.ceil(remainingActions / daily);
  if (actionDays == null) {
    return { days: remainingDays > 0 ? remainingDays : null, label: "Need governed volume to estimate promotion" };
  }
  const days = Math.max(actionDays, remainingDays);
  return {
    days,
    label: days === 0 ? "Gates met · human sign-off required" : `${days} day${days === 1 ? "" : "s"} at the current monthly volume`,
  };
}

export function forecastAutonomyAndRoi(raw: AutonomyForecastInput): AutonomyForecast {
  const input: AutonomyForecastInput = {
    monthlyGovernedCalls: finiteNonNegative(raw.monthlyGovernedCalls),
    hourlyRateUsd: finiteNonNegative(raw.hourlyRateUsd, DEFAULT_HOURLY_RATE_USD),
    executionSuccessRate: clamp01(raw.executionSuccessRate),
    overrideRate: clamp01(raw.overrideRate),
    avgCostPerCallUsd: finiteNonNegative(raw.avgCostPerCallUsd),
    benchmarkMinutes: finiteNonNegative(raw.benchmarkMinutes ?? DEFAULT_BENCHMARK_MINUTES, DEFAULT_BENCHMARK_MINUTES),
    currentLevel: raw.currentLevel,
  };

  const signals = signalsFromForecastInputs(input);
  const trust = computeTrustScore(signals);
  const record = trackRecordFromForecastInputs(input);
  const projectedTier = projectTier(record, trust.score);
  const snapshot = evaluateEarnedAutonomy({
    currentLevel: raw.currentLevel ?? projectedTier,
    record,
    trustScore: trust.score,
    safetyFloorApplied: trust.safetyFloorApplied,
  });
  const diagnosed = diagnosePromotionBottleneck(snapshot);
  const bottleneck =
    projectedTier === "probation"
      ? {
          ...diagnosed,
          headline: "Starting tier: Probation — raise execution reliability or lower override rate to unlock Standard",
        }
      : diagnosed;
  const timing =
    projectedTier === "probation"
      ? {
          days: null,
          label: "Starting tier: Probation — raise execution reliability or lower override rate to unlock Standard",
        }
      : estimateDaysToPromotion({
          snapshot: evaluateEarnedAutonomy({
            currentLevel: projectedTier,
            record,
            trustScore: trust.score,
            safetyFloorApplied: trust.safetyFloorApplied,
          }),
          monthlyCalls: input.monthlyGovernedCalls,
        });

  const completedTasks = Math.round(input.monthlyGovernedCalls * input.executionSuccessRate);
  const spendUsd = roundUsd(input.monthlyGovernedCalls * input.avgCostPerCallUsd);
  const qualityDiscount = computeQualityDiscount({
    calls: Math.max(1, Math.round(input.monthlyGovernedCalls)),
    policyBlocks: 0,
    toolFailures: Math.max(0, Math.round(input.monthlyGovernedCalls) - completedTasks),
    approvalRejections: Math.round(input.monthlyGovernedCalls * input.overrideRate),
    approvals: Math.max(1, Math.round(input.monthlyGovernedCalls * input.overrideRate) + completedTasks),
  });

  const monthly: MonthlyRoiPoint[] = [];
  let cumulative = 0;
  for (let month = 1; month <= 12; month += 1) {
    const roi = computeAuditableRoi({
      verifiedOutcomes: completedTasks,
      benchmarkHumanMinutes: input.benchmarkMinutes ?? DEFAULT_BENCHMARK_MINUTES,
      hourlyRateUsd: input.hourlyRateUsd,
      complianceHoursSaved: 0,
      llmCostUsd: spendUsd,
      platformCostUsd: 0,
      qualityDiscount,
    });
    cumulative = roundUsd(cumulative + roi.netRoiUsd);
    monthly.push({
      month,
      label: `M${month}`,
      netRoiUsd: roi.netRoiUsd,
      cumulativeNetRoiUsd: cumulative,
      spendUsd,
    });
  }

  return {
    trust,
    projectedTier,
    projectedTierLabel: TIER_LABELS[projectedTier],
    daysToPromotion: timing.days,
    daysToPromotionLabel: timing.label,
    snapshot,
    bottleneck,
    monthly,
    yearNetRoiUsd: cumulative,
    monthlySpendUsd: spendUsd,
    lowSample: spendUsd < 5,
    mapping:
      "Reliability uses execution success. Approval and compliance use 1 − override rate. Efficiency uses average cost against a 2× headroom budget. ROI uses completed tasks × 12 benchmark minutes × hourly rate × (1 − quality discount) − monthly call spend.",
  };
}
