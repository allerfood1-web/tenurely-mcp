import type { AutonomyLevel } from "./constants";
import { TIER_LABELS } from "./earned-autonomy";

export const HYSTERESIS_WINDOW_DAYS = 14;
export const HYSTERESIS_MIN_GOVERNED_CALLS = 50;
export const HYSTERESIS_TRUSTED_THRESHOLD = 80;
export const HYSTERESIS_SENIOR_THRESHOLD = 90;

export const AUTONOMY_HYSTERESIS_SCENARIO_IDS = [
  "steady_clean_run",
  "policy_violation",
  "low_sample_guard",
] as const;

export type AutonomyHysteresisScenarioId = (typeof AUTONOMY_HYSTERESIS_SCENARIO_IDS)[number];

export type AutonomyHysteresisPoint = {
  day: number;
  label: string;
  score: number;
};

export type AutonomyHysteresisLedgerVerdict =
  | "PROMOTED · Trusted"
  | "DEMOTED · Fail-Closed"
  | "HELD · Minimum 50-call sample not met";

export type AutonomyHysteresisScenario = {
  id: AutonomyHysteresisScenarioId;
  label: string;
  summary: string;
};

export type AutonomyHysteresisResult = {
  scenarioId: AutonomyHysteresisScenarioId;
  scenarioLabel: string;
  series: AutonomyHysteresisPoint[];
  currentTier: AutonomyLevel;
  currentTierLabel: string;
  currentScore: number;
  windowCalls: number;
  hysteresisGate: string;
  ledgerVerdict: AutonomyHysteresisLedgerVerdict;
  promotionSlow: true;
  demotionInstant: boolean;
  humanSignOffRequired: boolean;
  humanSignOffRecorded: boolean;
  auditEvent: string | null;
};

export const AUTONOMY_HYSTERESIS_SCENARIOS: readonly AutonomyHysteresisScenario[] = [
  {
    id: "steady_clean_run",
    label: "Steady Clean Run → Earned Promotion",
    summary: "14-day sustained trajectory crossing 80.0 with 142 governed calls.",
  },
  {
    id: "policy_violation",
    label: "Policy Violation → Instant Demotion",
    summary: "Trusted 88.4 hits one unapproved prod write and drops fail-closed.",
  },
  {
    id: "low_sample_guard",
    label: "Low-Sample Guard → Promotion Held",
    summary: "Score 91.2 on 14 calls stays held until the 50-call sample is met.",
  },
];

const STEADY_CLEAN_SCORES = [72.4, 73.1, 74.0, 75.2, 76.3, 77.1, 78.0, 78.8, 79.6, 80.4, 81.5, 82.6, 83.7, 84.8] as const;
const POLICY_VIOLATION_SCORES = [87.6, 87.8, 88.0, 88.1, 88.2, 88.2, 88.3, 88.3, 88.4, 88.4, 88.4, 88.4, 88.4, 58.4] as const;
const LOW_SAMPLE_SCORES = [78.2, 80.1, 82.0, 83.6, 85.1, 86.4, 87.5, 88.4, 89.2, 89.8, 90.3, 90.7, 91.0, 91.2] as const;

function seriesFrom(scores: readonly number[]): AutonomyHysteresisPoint[] {
  return scores.map((score, index) => ({
    day: index + 1,
    label: `D${index + 1}`,
    score,
  }));
}

function lastScore(series: AutonomyHysteresisPoint[]): number {
  return series[series.length - 1]?.score ?? 0;
}

export function isAutonomyHysteresisScenarioId(value: string): value is AutonomyHysteresisScenarioId {
  return (AUTONOMY_HYSTERESIS_SCENARIO_IDS as readonly string[]).includes(value);
}

export function evaluateAutonomyHysteresis(scenarioId: AutonomyHysteresisScenarioId): AutonomyHysteresisResult {
  if (scenarioId === "steady_clean_run") {
    const series = seriesFrom(STEADY_CLEAN_SCORES);
    const currentScore = lastScore(series);
    return {
      scenarioId,
      scenarioLabel: AUTONOMY_HYSTERESIS_SCENARIOS[0]!.label,
      series,
      currentTier: "trusted",
      currentTierLabel: TIER_LABELS.trusted,
      currentScore,
      windowCalls: 142,
      hysteresisGate: "Sustained 80.0 · 142 calls · owner sign-off",
      ledgerVerdict: "PROMOTED · Trusted",
      promotionSlow: true,
      demotionInstant: false,
      humanSignOffRequired: true,
      humanSignOffRecorded: true,
      auditEvent: "autonomy.promoted.trusted",
    };
  }

  if (scenarioId === "policy_violation") {
    const series = seriesFrom(POLICY_VIOLATION_SCORES);
    return {
      scenarioId,
      scenarioLabel: AUTONOMY_HYSTERESIS_SCENARIOS[1]!.label,
      series,
      currentTier: "probation",
      currentTierLabel: TIER_LABELS.probation,
      currentScore: 58.4,
      windowCalls: 96,
      hysteresisGate: "Fail-closed · unapproved prod write",
      ledgerVerdict: "DEMOTED · Fail-Closed",
      promotionSlow: true,
      demotionInstant: true,
      humanSignOffRequired: false,
      humanSignOffRecorded: false,
      auditEvent: "autonomy.demoted.fail_closed",
    };
  }

  const series = seriesFrom(LOW_SAMPLE_SCORES);
  return {
    scenarioId: "low_sample_guard",
    scenarioLabel: AUTONOMY_HYSTERESIS_SCENARIOS[2]!.label,
    series,
    currentTier: "trusted",
    currentTierLabel: TIER_LABELS.trusted,
    currentScore: 91.2,
    windowCalls: 14,
    hysteresisGate: "Minimum 50-call sample not met",
    ledgerVerdict: "HELD · Minimum 50-call sample not met",
    promotionSlow: true,
    demotionInstant: false,
    humanSignOffRequired: true,
    humanSignOffRecorded: false,
    auditEvent: null,
  };
}

export function hysteresisWindowSustainedAbove(series: readonly AutonomyHysteresisPoint[], threshold: number): boolean {
  if (series.length < HYSTERESIS_WINDOW_DAYS) return false;
  return series.every((point) => point.score >= threshold);
}

export function hysteresisCrossedThreshold(series: readonly AutonomyHysteresisPoint[], threshold: number): boolean {
  return series.some((point) => point.score >= threshold);
}
