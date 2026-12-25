import {
  evaluateDemotion,
  evaluatePromotion,
  nextLevel,
  overrideRate,
  previousLevel,
  type ActionTrackRecord,
  type DemotionInput,
  type LevelChange,
} from "./autonomy";
import { AUTONOMY_LEVELS, type AutonomyLevel } from "./constants";

export const TIER_LABELS: Record<AutonomyLevel, string> = {
  probation: "Probation",
  standard: "Standard",
  trusted: "Trusted",
  senior: "Senior Autonomous",
};

export type PromotionReasonCode =
  | "PROMOTE_PROBATION_STANDARD"
  | "PROMOTE_STANDARD_TRUSTED"
  | "PROMOTE_TRUSTED_SENIOR"
  | "HOLD_INSUFFICIENT_ACTIONS"
  | "HOLD_OVERRIDE_RATE"
  | "HOLD_INCIDENT_WINDOW"
  | "HOLD_TRUST_BELOW_GATE"
  | "HOLD_ALREADY_SENIOR"
  | "HOLD_SAFETY_FLOOR";

export type DemotionReasonCode =
  | "DEMOTE_INCIDENT"
  | "DEMOTE_BUDGET_BREACH"
  | "DEMOTE_ERROR_RATE"
  | "DEMOTE_SAFETY_FLOOR"
  | "DEMOTE_POLICY_VIOLATION"
  | "HOLD_FLOOR_PROBATION";

export type TierGate = {
  from: AutonomyLevel;
  to: AutonomyLevel;
  minGovernedActions: number;
  actionField: "approvedActions" | "totalActions";
  maxOverrideRate: number;
  incidentFreeDays: number;
  minTrustScore: number;
};

export const TIER_GATES: readonly TierGate[] = [
  {
    from: "probation",
    to: "standard",
    minGovernedActions: 25,
    actionField: "approvedActions",
    maxOverrideRate: 0.1,
    incidentFreeDays: 0,
    minTrustScore: 60,
  },
  {
    from: "standard",
    to: "trusted",
    minGovernedActions: 100,
    actionField: "totalActions",
    maxOverrideRate: 0.03,
    incidentFreeDays: 14,
    minTrustScore: 75,
  },
  {
    from: "trusted",
    to: "senior",
    minGovernedActions: 250,
    actionField: "totalActions",
    maxOverrideRate: 0.01,
    incidentFreeDays: 30,
    minTrustScore: 85,
  },
];

export type CriterionProgress = {
  id: "governed_actions" | "override_rate" | "incident_free_days" | "trust_score";
  label: string;
  current: number;
  required: number;
  unit: "count" | "rate" | "days" | "score";
  met: boolean;
  progress: number;
};

export type EarnedAutonomySnapshot = {
  currentLevel: AutonomyLevel;
  nextLevel: AutonomyLevel | null;
  gate: TierGate | null;
  criteria: CriterionProgress[];
  eligible: boolean;
  reasonCode: PromotionReasonCode | DemotionReasonCode;
  reason: string;
};

function clampProgress(current: number, required: number, invert = false): number {
  if (required <= 0) return 1;
  if (invert) {
    if (current <= required) return 1;
    return Math.max(0, Math.min(1, required / current));
  }
  return Math.max(0, Math.min(1, current / required));
}

export function gateForLevel(level: AutonomyLevel): TierGate | null {
  return TIER_GATES.find((gate) => gate.from === level) ?? null;
}

export function incidentFreeDays(record: ActionTrackRecord, gate: TierGate): number {
  if (gate.incidentFreeDays >= 30) return record.incidentsIn30Days === 0 ? 30 : 0;
  if (gate.incidentFreeDays >= 14) return record.incidentsIn14Days === 0 ? 14 : 0;
  return gate.incidentFreeDays;
}

export function evaluateEarnedAutonomy(input: {
  currentLevel: AutonomyLevel;
  record: ActionTrackRecord;
  trustScore: number;
  safetyFloorApplied?: boolean;
}): EarnedAutonomySnapshot {
  const { currentLevel, record, trustScore } = input;
  const upcoming = nextLevel(currentLevel);
  const gate = gateForLevel(currentLevel);

  if (input.safetyFloorApplied) {
    return {
      currentLevel,
      nextLevel: upcoming,
      gate,
      criteria: gate ? criteriaFor(gate, record, trustScore) : [],
      eligible: false,
      reasonCode: "HOLD_SAFETY_FLOOR",
      reason: "Safety floor is active. Promotion stays blocked until the incident window clears.",
    };
  }

  if (!gate || !upcoming) {
    return {
      currentLevel,
      nextLevel: null,
      gate: null,
      criteria: [],
      eligible: false,
      reasonCode: "HOLD_ALREADY_SENIOR",
      reason: "Senior Autonomous is the highest earned tier.",
    };
  }

  const criteria = criteriaFor(gate, record, trustScore);
  const actions = gate.actionField === "approvedActions" ? record.approvedActions : record.totalActions;
  const rate = overrideRate(record);
  const cleanDays = incidentFreeDays(record, gate);

  if (actions < gate.minGovernedActions) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INSUFFICIENT_ACTIONS", `Needs ${gate.minGovernedActions} governed actions.`);
  }
  if (rate >= gate.maxOverrideRate) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_OVERRIDE_RATE", `Override rate must stay under ${gate.maxOverrideRate * 100}%.`);
  }
  if (cleanDays < gate.incidentFreeDays) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INCIDENT_WINDOW", `Needs ${gate.incidentFreeDays} incident-free days.`);
  }
  if (trustScore < gate.minTrustScore) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_TRUST_BELOW_GATE", `Trust score must be at least ${gate.minTrustScore}.`);
  }

  const track = evaluatePromotion({ currentLevel, record });
  if (track.kind !== "promote") {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INSUFFICIENT_ACTIONS", "Track-record gates are not met.");
  }

  const reasonCode: PromotionReasonCode =
    currentLevel === "probation"
      ? "PROMOTE_PROBATION_STANDARD"
      : currentLevel === "standard"
        ? "PROMOTE_STANDARD_TRUSTED"
        : "PROMOTE_TRUSTED_SENIOR";

  return {
    currentLevel,
    nextLevel: upcoming,
    gate,
    criteria,
    eligible: true,
    reasonCode,
    reason: `${TIER_LABELS[currentLevel]} → ${TIER_LABELS[upcoming]} gates are met. Human sign-off is still required.`,
  };
}

export function evaluateEarnedDemotion(input: DemotionInput & { safetyFloor?: boolean; policyViolation?: boolean }): {
  change: LevelChange;
  reasonCode: DemotionReasonCode | "HOLD";
} {
  if (input.currentLevel === "probation") {
    return { change: { kind: "hold", level: "probation" }, reasonCode: "HOLD_FLOOR_PROBATION" };
  }
  if (input.policyViolation) {
    const down = previousLevel(input.currentLevel);
    return {
      change: down
        ? { kind: "demote", from: input.currentLevel, to: down, reason: "incident" }
        : { kind: "hold", level: input.currentLevel },
      reasonCode: "DEMOTE_POLICY_VIOLATION",
    };
  }
  if (input.safetyFloor) {
    const down = previousLevel(input.currentLevel);
    return {
      change: down
        ? { kind: "demote", from: input.currentLevel, to: down, reason: "incident" }
        : { kind: "hold", level: input.currentLevel },
      reasonCode: "DEMOTE_SAFETY_FLOOR",
    };
  }
  const change = evaluateDemotion(input);
  if (change.kind !== "demote") return { change, reasonCode: "HOLD" };
  const reasonCode: DemotionReasonCode =
    change.reason === "incident"
      ? "DEMOTE_INCIDENT"
      : change.reason === "budget_breach"
        ? "DEMOTE_BUDGET_BREACH"
        : "DEMOTE_ERROR_RATE";
  return { change, reasonCode };
}

function criteriaFor(gate: TierGate, record: ActionTrackRecord, trustScore: number): CriterionProgress[] {
  const actions = gate.actionField === "approvedActions" ? record.approvedActions : record.totalActions;
  const rate = overrideRate(record);
  const cleanDays = incidentFreeDays(record, gate);
  return [
    {
      id: "governed_actions",
      label: "Governed actions",
      current: actions,
      required: gate.minGovernedActions,
      unit: "count",
      met: actions >= gate.minGovernedActions,
      progress: clampProgress(actions, gate.minGovernedActions),
    },
    {
      id: "override_rate",
      label: "Override rate",
      current: rate,
      required: gate.maxOverrideRate,
      unit: "rate",
      met: rate < gate.maxOverrideRate,
      progress: rate < gate.maxOverrideRate ? 1 : clampProgress(rate, gate.maxOverrideRate, true),
    },
    {
      id: "incident_free_days",
      label: "Incident-free days",
      current: cleanDays,
      required: gate.incidentFreeDays,
      unit: "days",
      met: cleanDays >= gate.incidentFreeDays,
      progress: gate.incidentFreeDays === 0 ? 1 : clampProgress(cleanDays, gate.incidentFreeDays),
    },
    {
      id: "trust_score",
      label: "Trust score",
      current: trustScore,
      required: gate.minTrustScore,
      unit: "score",
      met: trustScore >= gate.minTrustScore,
      progress: clampProgress(trustScore, gate.minTrustScore),
    },
  ];
}

function hold(
  currentLevel: AutonomyLevel,
  upcoming: AutonomyLevel,
  gate: TierGate,
  criteria: CriterionProgress[],
  reasonCode: PromotionReasonCode,
  reason: string,
): EarnedAutonomySnapshot {
  return {
    currentLevel,
    nextLevel: upcoming,
    gate,
    criteria,
    eligible: false,
    reasonCode,
    reason,
  };
}

export function autonomyLevelIndex(level: AutonomyLevel): number {
  return AUTONOMY_LEVELS.indexOf(level);
}
